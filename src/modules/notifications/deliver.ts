/**
 * The queue. One `deliverDue` finds what is due for everyone, writes it down (`push_deliveries`, unique per browser and
 * notification) and sends what is waiting. All state is in the database: a restart goes on from there, and a second process
 * neither plans nor sends the same row again.
 *
 * Sending cannot be exactly-once: after a crash between the push service's answer and `sent` the row's lease runs out and it goes
 * out again. The second copy has the same `Topic` and `tag`, so it replaces the first one on the device.
 */
import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { asUser } from "../../db/database";
import { pushDeliveries, pushSubscriptions } from "../../db/notification-schema";
import { hiddenMessage } from "./message";
import { isQuiet } from "./quiet";
import type { SendPush, SendResult } from "./send";
import { readSettings } from "./settings";
import { noticeSources } from "./sources";
import type { Notice, NoticeContext, NoticeSource } from "./sources/source";
import { listBrowsers, listRecipients, type Browser } from "./subscriptions";

/** How long a claimed row belongs to the one who sends it: well over one sending. */
export const leaseMs = 2 * 60_000;
/** Between tries after a failure; the last one repeats until the notification expires. */
const backoffMs = [30_000, 60_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];
const longestWaitMs = 60 * 60_000;
/** Remembered well past the longest time a notification can still be found due (RLS allows from 3 days). */
const keepDays = 7;

export type DeliverOptions = {
  now?: () => Date;
  send: SendPush;
  sources?: readonly NoticeSource[];
  /** Server log: our own words, kinds and codes; never a title, an address or a person. */
  log?: (line: string) => void;
  /** Stop before the next sending (the server is closing). */
  stopped?: () => boolean;
  /** Only these people (tests). */
  only?: readonly string[];
  /** People at a time. */
  parallel?: number;
};

type Row = { id: string; subscriptionId: string; key: string; attempts: number; expiresAt: Date };

export async function deliverDue(options: DeliverOptions): Promise<void> {
  const { only, stopped = () => false, parallel = 2, log = console.error } = options;
  const people = [...await listRecipients()].filter(([userId]) => !only || only.includes(userId));
  const next = async () => {
    for (let person = people.shift(); person && !stopped(); person = people.shift()) {
      try {
        await deliverTo(person[0], person[1], options);
      } catch (error) {
        // One person's failure is not the others'.
        log(`[powiadomienia] ${errorName(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, next));
}

/** The error's kind only: its message may hold a query with someone's data. */
export function errorName(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const code = (cause as { code?: unknown } | null)?.code;
  return `błąd: ${cause instanceof Error ? cause.name : "nieznany"}${typeof code === "string" ? ` (${code})` : ""}`;
}

const kindOf = (key: string) => key.slice(0, key.indexOf(":"));

async function deliverTo(userId: string, browserIds: readonly string[], options: DeliverOptions) {
  const { now = () => new Date(), sources = noticeSources, stopped = () => false, log = console.error } = options;
  const browsers = await listBrowsers(userId, browserIds);
  if (browsers.length === 0) return;
  const context = await contextOf(userId, now());
  const held = (source: NoticeSource) => !source.timed && isQuiet(now(), context.settings.quiet);

  const failed = new Set<string>();
  for (const source of sources) {
    if (context.settings.muted.includes(source.kind) || held(source)) continue;
    try {
      await plan(userId, browsers, await source.find(context), context.now);
    } catch (error) {
      failed.add(source.kind);
      log(`[powiadomienia] ${source.kind}: ${errorName(error)}`);
    }
  }

  const waiting = await asUser(userId, (tx) => tx.select({
    id: pushDeliveries.id, subscriptionId: pushDeliveries.subscriptionId, key: pushDeliveries.key, attempts: pushDeliveries.attempts,
    expiresAt: pushDeliveries.expiresAt,
  }).from(pushDeliveries).where(and(
    eq(pushDeliveries.userId, userId), eq(pushDeliveries.status, "pending"), lte(pushDeliveries.nextAttemptAt, now()),
    inArray(pushDeliveries.subscriptionId, browsers.map(({ id }) => id)),
  )).orderBy(asc(pushDeliveries.nextAttemptAt), asc(pushDeliveries.id)), { accessMode: "read only" });
  const gone = new Set<string>();
  for (const row of waiting) {
    if (stopped()) return;
    const source = sources.find(({ kind }) => kind === kindOf(row.key));
    // A kind this version does not know (a rolled back deployment) waits for one that does, or expires.
    if (gone.has(row.subscriptionId) || failed.has(kindOf(row.key))) continue;
    if (now() > row.expiresAt) await settle(userId, row.id, "dropped");
    else if (source && !held(source)) {
      const result = await deliver(userId, row, source, browsers.find(({ id }) => id === row.subscriptionId)!, options);
      if (result?.outcome === "gone") gone.add(row.subscriptionId);
      if (result?.outcome === "retry") log(`[powiadomienia] ${source.kind}: usługa push nie przyjęła wiadomości (${result.status ?? "brak połączenia"})`);
    }
  }
  await forgetOld(userId);
}

const contextOf = async (userId: string, now: Date): Promise<NoticeContext> =>
  ({ userId, now, settings: await asUser(userId, (tx) => readSettings(tx, userId), { accessMode: "read only" }) });

/** Writes down what is due now; what is already there stays as it is, sent or not. */
async function plan(userId: string, browsers: readonly Browser[], notices: readonly Notice[], now: Date) {
  const due = notices.filter(({ due, expires }) => due <= now && now <= expires);
  const rows = due.flatMap((notice) => browsers
    // Not what was due before the browser was turned on.
    .filter(({ createdAt }) => createdAt <= notice.due)
    .map(({ id }) => ({ userId, subscriptionId: id, key: notice.key, nextAttemptAt: now, expiresAt: notice.expires })));
  if (rows.length > 0) await asUser(userId, (tx) => tx.insert(pushDeliveries).values(rows).onConflictDoNothing());
}

/** Takes the row for `leaseMs`; `false` when another process was first or the browser has been signed out. */
async function claim(userId: string, { id }: Row, now: Date): Promise<boolean> {
  const claimed = await asUser(userId, (tx) => tx.update(pushDeliveries)
    .set({ attempts: sql`least(${pushDeliveries.attempts} + 1, 1000)`, nextAttemptAt: new Date(now.getTime() + leaseMs) })
    .where(and(eq(pushDeliveries.id, id), eq(pushDeliveries.status, "pending"), lte(pushDeliveries.nextAttemptAt, now)))
    .returning({ id: pushDeliveries.id }));
  return claimed.length === 1;
}

async function deliver(
  userId: string, row: Row, source: NoticeSource, browser: Browser, { now = () => new Date(), send }: DeliverOptions,
): Promise<SendResult | null> {
  if (!await claim(userId, row, now())) return null;
  // Everything once more, at the last moment: settings, membership, done, moved, deleted.
  const context = await contextOf(userId, now());
  const notice = context.settings.muted.includes(source.kind) ? undefined : (await source.find(context)).find(({ key }) => key === row.key);
  const message = await notice?.message();
  if (!notice || !message) {
    await settle(userId, row.id, "dropped");
    return null;
  }
  const result = await send(browser, {
    key: row.key, userId, message: context.settings.hideContent ? hiddenMessage(message) : message,
    expiresAt: row.expiresAt, urgent: source.timed, now: now(),
  });
  if (result.outcome === "sent") await settle(userId, row.id, "sent");
  else if (result.outcome === "gone") await asUser(userId, (tx) => tx.delete(pushSubscriptions).where(eq(pushSubscriptions.id, browser.id)));
  else {
    const wait = Math.min(Math.max(result.afterMs ?? 0, backoffMs[Math.min(row.attempts, backoffMs.length - 1)]), longestWaitMs);
    await asUser(userId, (tx) => tx.update(pushDeliveries).set({ nextAttemptAt: new Date(now().getTime() + wait) }).where(eq(pushDeliveries.id, row.id)));
  }
  return result;
}

const settle = (userId: string, id: string, status: "sent" | "dropped") =>
  asUser(userId, (tx) => tx.update(pushDeliveries).set({ status }).where(eq(pushDeliveries.id, id)));

const forgetOld = (userId: string) => asUser(userId, (tx) => tx.delete(pushDeliveries)
  .where(and(eq(pushDeliveries.userId, userId), lt(pushDeliveries.createdAt, sql`now() - make_interval(days => ${keepDays})`))));
