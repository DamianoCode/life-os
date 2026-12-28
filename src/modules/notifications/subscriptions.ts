import { and, asc, desc, DrizzleQueryError, eq, ne, notInArray, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { asUser, db } from "../../db/database";
import { pushSubscriptions } from "../../db/notification-schema";
import type { Target } from "./send";

/** Browsers of one person; the next one replaces the one not seen for the longest time. */
export const subscriptionLimit = 10;

export type Browser = Target & { id: string; createdAt: Date };

const browserColumns = {
  id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth,
  createdAt: pushSubscriptions.createdAt,
};

/**
 * Turns notifications on for a browser, or confirms that they are on (every opening of the app does). The browser moves
 * to the current session, so a new password or signing in again does not end them. `false`: the session has just ended or the
 * address belongs to someone else's browser.
 */
export async function saveSubscription(user: { id: string; sessionId: string }, { endpoint, p256dh, auth }: Target): Promise<boolean> {
  try {
    await asUser(user.id, async (tx) => {
      await tx.execute(sql`select public.release_push_endpoint(${endpoint}, ${p256dh}, ${auth})`);
      await tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.sessionId, user.sessionId), ne(pushSubscriptions.endpoint, endpoint)));
      const values = { sessionId: user.sessionId, p256dh, auth };
      const [{ id }] = await tx.insert(pushSubscriptions).values({ userId: user.id, endpoint, ...values })
        .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { ...values, seenAt: sql`now()` } })
        .returning({ id: pushSubscriptions.id });
      const newest = tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, user.id))
        .orderBy(sql`(${pushSubscriptions.id} = ${id}) desc`, desc(pushSubscriptions.seenAt), pushSubscriptions.id).limit(subscriptionLimit);
      await tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, user.id), notInArray(pushSubscriptions.id, newest)));
    });
    return true;
  } catch (error) {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    // 23503: the session is gone (signed out meanwhile). 42501: the address is another account's, with other keys.
    if (cause instanceof DatabaseError && (cause.code === "23503" || cause.code === "42501")) return false;
    throw error;
  }
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await asUser(userId, (tx) => tx.delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint))));
}

export async function findSubscription(userId: string, endpoint: string): Promise<Browser | null> {
  const [row] = await asUser(userId, (tx) => tx.select(browserColumns).from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint))), { accessMode: "read only" });
  return row ?? null;
}

/** The person's browsers among `ids` (from `listRecipients`). */
export async function listBrowsers(userId: string, ids: readonly string[]): Promise<Browser[]> {
  const rows = await asUser(userId, (tx) => tx.select(browserColumns).from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId)).orderBy(asc(pushSubscriptions.createdAt), pushSubscriptions.id), { accessMode: "read only" });
  return rows.filter(({ id }) => ids.includes(id));
}

/** Who has a browser to send to in a valid session: all the background sender learns without being anyone. */
export async function listRecipients(): Promise<Map<string, string[]>> {
  const { rows } = await db.execute<{ user_id: string; subscription_id: string }>(sql`select user_id, subscription_id from public.push_recipients()`);
  const recipients = new Map<string, string[]>();
  for (const { user_id: userId, subscription_id: id } of rows) recipients.set(userId, [...recipients.get(userId) ?? [], id]);
  return recipients;
}
