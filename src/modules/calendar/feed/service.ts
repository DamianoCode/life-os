import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { calendarEventExceptions, calendarEvents, calendarFeeds } from "../../../db/calendar-schema";
import { asUser, db } from "../../../db/database";
import { calendarFeedLock } from "../../../lib/auth";
import { maskToWeekdays, type RepeatRule } from "../recurrence";
import { buildCalendar, qualifyFeed, type FeedEntry, type FeedEvent, type FeedException } from "./ics";
import { createFeedToken, hashFeedToken } from "./token";

/** At most this many events (single ones and series) and exceptions are read for one feed; the body has its own byte limit. */
export const feedLimits = { events: 3000, exceptions: 5000 } as const;
/** `last_used_at` is written at most this often. */
const touchIntervalSeconds = 3600;

export type CalendarFeedStatus = { createdAt: Date; lastUsedAt: Date | null };

export async function getCalendarFeedStatus(userId: string): Promise<CalendarFeedStatus | null> {
  const [row] = await asUser(userId, (tx) => tx.select({ createdAt: calendarFeeds.createdAt, lastUsedAt: calendarFeeds.lastUsedAt })
    .from(calendarFeeds).where(eq(calendarFeeds.userId, userId)), { accessMode: "read only" });
  return row ?? null;
}

/** The link state a form was rendered against: its creation time, "" for no link. */
export function feedVersion(status: { createdAt: Date } | null | undefined): string {
  return status ? status.createdAt.toISOString() : "";
}

/**
 * A new link: the token comes back once and only its hash is stored. An existing link is replaced, so the old
 * address stops working at once ("Utwórz nowy link"). With `expected` (`feedVersion` of the state the form showed)
 * nothing happens when the link has changed since, e.g. a form sent again by a page refresh: null.
 *
 * `stillSignedIn` is asked under the lock a password reset takes before it ends the sessions and the link. A request that
 * was let in just before a reset therefore cannot leave a link behind after it.
 */
export async function createCalendarFeed(userId: string, expected?: string, stillSignedIn?: () => Promise<boolean>): Promise<string | null> {
  const token = createFeedToken();
  const tokenHash = hashFeedToken(token);
  const done = await asUser(userId, async (tx) => {
    await tx.execute(calendarFeedLock(userId));
    if (stillSignedIn && !await stillSignedIn()) return false;
    if (expected === "") {
      const created = await tx.insert(calendarFeeds).values({ userId, tokenHash }).onConflictDoNothing()
        .returning({ userId: calendarFeeds.userId });
      return created.length === 1;
    }
    const [current] = await tx.select({ createdAt: calendarFeeds.createdAt }).from(calendarFeeds)
      .where(eq(calendarFeeds.userId, userId)).for("update");
    if (expected !== undefined && feedVersion(current) !== expected) return false;
    await tx.insert(calendarFeeds).values({ userId, tokenHash })
      .onConflictDoUpdate({ target: calendarFeeds.userId, set: { tokenHash, createdAt: sql`now()`, lastUsedAt: null } });
    return true;
  });
  return done ? token : null;
}

/** "Wyłącz link": the row goes, so a disabled link and an unknown one look the same to the feed route. */
export async function disableCalendarFeed(userId: string, expected?: string): Promise<boolean> {
  return asUser(userId, async (tx) => {
    const [current] = await tx.select({ createdAt: calendarFeeds.createdAt }).from(calendarFeeds)
      .where(eq(calendarFeeds.userId, userId)).for("update");
    if (!current || (expected !== undefined && feedVersion(current) !== expected)) return false;
    await tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId));
    return true;
  });
}

/** Whose link this is (by the token's hash), or null for an unknown or disabled one. */
export async function findCalendarFeedUser(tokenHash: string): Promise<string | null> {
  const { rows } = await db.execute<{ user_id: string | null }>(sql`select public.calendar_feed_user(${tokenHash}) as user_id`);
  return rows[0]?.user_id ?? null;
}

/** Notes the link was used, at most once an hour (one conditional UPDATE, nothing written in between). */
export async function touchCalendarFeed(userId: string, tokenHash: string): Promise<void> {
  await asUser(userId, (tx) => tx.update(calendarFeeds).set({ lastUsedAt: sql`now()` }).where(and(
    eq(calendarFeeds.userId, userId), eq(calendarFeeds.tokenHash, tokenHash),
    or(isNull(calendarFeeds.lastUsedAt), lt(calendarFeeds.lastUsedAt, sql`now() - make_interval(secs => ${touchIntervalSeconds})`)),
  )));
}

type EventRow = typeof calendarEvents.$inferSelect;

function ruleOf(row: EventRow): RepeatRule | null {
  if (row.repeatFrequency === null) return null;
  return {
    frequency: row.repeatFrequency, interval: row.repeatInterval,
    weekdays: row.repeatWeekdays === null ? null : maskToWeekdays(row.repeatWeekdays),
    monthlyMode: row.repeatMonthly, until: row.repeatUntil, count: row.repeatCount,
  };
}

const hhmm = (time: string | null) => time === null ? null : time.slice(0, 5);

/** A feed's qualified entries, most important first, and how many events the limits left out (whole events only). */
export type CalendarFeed = { entries: FeedEntry[]; omitted: number };

/**
 * What the person sees of their own events in the Kalendarz, for the feed: shared events of every household they are a
 * member of right now and their private events, read as them under RLS (nothing here bypasses a policy, so a removed
 * member's feed loses the household's events at the next fetch). One read-only snapshot.
 *
 * - Candidates in SQL: single events from `cutoff` on, series whose rule reaches `cutoff` (`repeat_end_day`) or with a
 *   copy moved there. Most important first: what is still ahead (`today` on) from the earliest start, then the past
 *   from the most recent. Over `feedLimits.events` (read one row more to know), the rest is left out.
 * - Exceptions: counted per series first, then a series is taken whole while the `feedLimits.exceptions` budget lasts,
 *   otherwise left out whole (a series without some of its exceptions would bring back cancelled dates).
 * - `tokenHash`: the link is checked again inside the snapshot, so a link replaced or disabled after the lookup reads
 *   nothing (null).
 */
export async function loadCalendarFeed(
  userId: string, cutoff: string, today: string, tokenHash?: string, limits: { events: number; exceptions: number } = feedLimits,
): Promise<CalendarFeed | null> {
  const own = or(eq(calendarEvents.visibility, "shared"), and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId)));
  const movedIn = sql`${calendarEvents.id} in (select ${calendarEventExceptions.eventId} from ${calendarEventExceptions}
    where not ${calendarEventExceptions.cancelled} and ${calendarEventExceptions.day} >= ${cutoff})`;
  const candidate = and(own, or(
    and(isNull(calendarEvents.repeatFrequency), gte(calendarEvents.day, cutoff)),
    and(isNotNull(calendarEvents.repeatFrequency), or(gte(calendarEvents.repeatEndDay, cutoff), movedIn)),
  ));
  const reach = sql`coalesce(${calendarEvents.repeatEndDay}, ${calendarEvents.day})`;
  const ahead = sql`${reach} >= ${today}`;

  const loaded = await asUser(userId, async (tx) => {
    if (tokenHash !== undefined) {
      const [link] = await tx.select({ userId: calendarFeeds.userId }).from(calendarFeeds)
        .where(and(eq(calendarFeeds.userId, userId), eq(calendarFeeds.tokenHash, tokenHash)));
      if (!link) return null;
    }
    const rows = await tx.select().from(calendarEvents).where(candidate)
      .orderBy(sql`case when ${ahead} then 0 else 1 end`, sql`case when ${ahead} then ${calendarEvents.day} end`, desc(reach), calendarEvents.id)
      .limit(limits.events + 1);
    let omitted = 0;
    if (rows.length > limits.events) {
      rows.length = limits.events;
      const [{ total }] = await tx.select({ total: count() }).from(calendarEvents).where(candidate);
      omitted += total - limits.events;
    }
    const repeating = rows.filter((row) => row.repeatFrequency !== null).map((row) => row.id);
    const counts = new Map<string, number>();
    if (repeating.length > 0) {
      const grouped = await tx.select({ eventId: calendarEventExceptions.eventId, total: count() }).from(calendarEventExceptions)
        .where(inArray(calendarEventExceptions.eventId, repeating)).groupBy(calendarEventExceptions.eventId);
      for (const { eventId, total } of grouped) counts.set(eventId, total);
    }
    let budget = limits.exceptions;
    const admitted = rows.filter((row) => {
      const needed = counts.get(row.id) ?? 0;
      if (needed > budget) {
        omitted += 1;
        return false;
      }
      budget -= needed;
      return true;
    });
    const withExceptions = admitted.filter((row) => (counts.get(row.id) ?? 0) > 0).map((row) => row.id);
    const exceptions = withExceptions.length === 0 ? [] : await tx.select().from(calendarEventExceptions)
      .where(inArray(calendarEventExceptions.eventId, withExceptions))
      .orderBy(calendarEventExceptions.eventId, calendarEventExceptions.occurrenceDay);
    return { rows: admitted, exceptions, omitted };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
  if (!loaded) return null;

  const byEvent = new Map<string, FeedException[]>();
  for (const row of loaded.exceptions) {
    const exception: FeedException = row.cancelled
      ? { occurrenceDay: row.occurrenceDay, cancelled: true, updatedAt: row.updatedAt }
      : {
        occurrenceDay: row.occurrenceDay, cancelled: false, updatedAt: row.updatedAt, day: row.day ?? row.occurrenceDay,
        startTime: hhmm(row.startTime), endTime: hhmm(row.endTime), title: row.title ?? "", location: row.location, note: row.note,
      };
    const list = byEvent.get(row.eventId);
    if (list) list.push(exception);
    else byEvent.set(row.eventId, [exception]);
  }
  const events = loaded.rows.map((row): FeedEvent => ({
    id: row.id, private: row.visibility === "private", rule: ruleOf(row), revision: row.revision,
    createdAt: row.createdAt, updatedAt: row.updatedAt, exceptions: byEvent.get(row.id) ?? [],
    day: row.day, startTime: hhmm(row.startTime), endTime: hhmm(row.endTime), title: row.title, location: row.location, note: row.note,
  }));
  return { entries: qualifyFeed(events, cutoff), omitted: loaded.omitted };
}

/** For the subscription page: how many events the feed holds now and how many its limits leave out. */
export async function calendarFeedContent(userId: string, cutoff: string, today: string): Promise<{ events: number; omitted: number }> {
  const feed = await loadCalendarFeed(userId, cutoff, today);
  if (!feed) return { events: 0, omitted: 0 };
  const { omitted } = buildCalendar(feed.entries);
  return { events: feed.entries.length - omitted, omitted: feed.omitted + omitted };
}
