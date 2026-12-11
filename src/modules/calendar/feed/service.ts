import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { calendarEventExceptions, calendarEvents, calendarFeeds } from "../../../db/calendar-schema";
import { asUser, db } from "../../../db/database";
import { maskToWeekdays, type RepeatRule } from "../recurrence";
import { inFeed, type FeedEvent, type FeedException } from "./ics";
import { createFeedToken, hashFeedToken } from "./token";

/** At most this many events (single ones and series) and exceptions go into one feed: a few MB at worst. */
export const feedLimits = { events: 3000, exceptions: 5000 } as const;
/** `last_used_at` is written at most this often. */
const touchIntervalSeconds = 3600;

export type CalendarFeedStatus = { createdAt: Date; lastUsedAt: Date | null };

export async function getCalendarFeedStatus(userId: string): Promise<CalendarFeedStatus | null> {
  const [row] = await asUser(userId, (tx) => tx.select({ createdAt: calendarFeeds.createdAt, lastUsedAt: calendarFeeds.lastUsedAt })
    .from(calendarFeeds).where(eq(calendarFeeds.userId, userId)), { accessMode: "read only" });
  return row ?? null;
}

/**
 * A new link: the token comes back once and only its hash is stored. An existing link is replaced, so the old
 * address stops working at once ("Utwórz nowy link").
 */
export async function createCalendarFeed(userId: string): Promise<string> {
  const token = createFeedToken();
  const tokenHash = hashFeedToken(token);
  await asUser(userId, (tx) => tx.insert(calendarFeeds).values({ userId, tokenHash })
    .onConflictDoUpdate({ target: calendarFeeds.userId, set: { tokenHash, createdAt: sql`now()`, lastUsedAt: null } }));
  return token;
}

/** "Wyłącz link": the row goes, so a disabled link and an unknown one look the same to the feed route. */
export async function disableCalendarFeed(userId: string): Promise<void> {
  await asUser(userId, (tx) => tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId)));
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

/**
 * What the person sees of their own events in the Kalendarz, for the feed: shared events of every household they are a
 * member of right now and their private events, read as them under RLS (nothing here bypasses a policy, so a removed
 * member's feed loses the household's events at the next fetch). Single events from `cutoff` on, series with an
 * occurrence from `cutoff` on, every exception of those series. One read-only snapshot.
 */
export async function loadCalendarFeed(userId: string, cutoff: string): Promise<FeedEvent[]> {
  const own = or(eq(calendarEvents.visibility, "shared"), and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId)));
  const movedIn = sql`${calendarEvents.id} in (select ${calendarEventExceptions.eventId} from ${calendarEventExceptions}
    where not ${calendarEventExceptions.cancelled} and ${calendarEventExceptions.day} >= ${cutoff})`;
  const candidate = or(
    and(isNull(calendarEvents.repeatFrequency), gte(calendarEvents.day, cutoff)),
    and(isNotNull(calendarEvents.repeatFrequency), or(isNull(calendarEvents.repeatUntil), gte(calendarEvents.repeatUntil, cutoff), movedIn)),
  );

  const { rows, exceptions } = await asUser(userId, async (tx) => {
    // Over the limit, series stay first, then single events from the newest.
    const rows = await tx.select().from(calendarEvents).where(and(own, candidate))
      .orderBy(sql`${calendarEvents.repeatFrequency} is null`, desc(calendarEvents.day), calendarEvents.id)
      .limit(feedLimits.events);
    const repeating = rows.filter((row) => row.repeatFrequency !== null).map((row) => row.id);
    const exceptions = repeating.length === 0 ? [] : await tx.select().from(calendarEventExceptions)
      .where(inArray(calendarEventExceptions.eventId, repeating))
      .orderBy(desc(calendarEventExceptions.occurrenceDay), calendarEventExceptions.eventId)
      .limit(feedLimits.exceptions);
    return { rows, exceptions };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });

  const byEvent = new Map<string, FeedException[]>();
  for (const row of exceptions) {
    const exception: FeedException = row.cancelled
      ? { occurrenceDay: row.occurrenceDay, cancelled: true, updatedAt: row.updatedAt }
      : {
        occurrenceDay: row.occurrenceDay, cancelled: false, updatedAt: row.updatedAt, day: row.day ?? row.occurrenceDay,
        startTime: hhmm(row.startTime), endTime: hhmm(row.endTime), title: row.title ?? "", location: row.location, note: row.note,
      };
    byEvent.set(row.eventId, [...byEvent.get(row.eventId) ?? [], exception]);
  }
  return rows.map((row): FeedEvent => ({
    id: row.id, private: row.visibility === "private", rule: ruleOf(row), revision: row.revision,
    createdAt: row.createdAt, updatedAt: row.updatedAt, exceptions: byEvent.get(row.id) ?? [],
    day: row.day, startTime: hhmm(row.startTime), endTime: hhmm(row.endTime), title: row.title, location: row.location, note: row.note,
  })).filter((event) => inFeed(event, cutoff))
    .sort((left, right) => left.day.localeCompare(right.day) || left.id.localeCompare(right.id));
}
