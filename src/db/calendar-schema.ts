import { sql } from "drizzle-orm";
import {
  boolean, check, date, index, integer, pgTable, primaryKey, smallint, text, time, timestamp, uuid,
} from "drizzle-orm/pg-core";
import { calendarEventVisibilities } from "../modules/calendar/types";
import { monthlyModes, repeatFrequencies } from "../modules/calendar/recurrence";
import { organization, user } from "./auth-schema";

export const calendarEvents = pgTable("calendar_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").references(() => organization.id),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id),
  visibility: text("visibility", { enum: calendarEventVisibilities }).notNull(),
  /** The event's day; for a repeating event its first occurrence (DTSTART). */
  day: date("day", { mode: "string" }).notNull(),
  startTime: time("start_time"),
  endTime: time("end_time"),
  title: text("title").notNull(),
  location: text("location"),
  note: text("note"),
  /** The repeat rule (RRULE); `null` = the event does not repeat. See `src/modules/calendar/recurrence.ts`. */
  repeatFrequency: text("repeat_frequency", { enum: repeatFrequencies }),
  repeatInterval: smallint("repeat_interval").default(1).notNull(),
  /** Weekly: bit 0 Monday … bit 6 Sunday (BYDAY). */
  repeatWeekdays: smallint("repeat_weekdays"),
  /** Monthly: by the day's number, its weekday in that week, or the last such weekday. */
  repeatMonthly: text("repeat_monthly", { enum: monthlyModes }),
  repeatUntil: date("repeat_until", { mode: "string" }),
  repeatCount: smallint("repeat_count"),
  /** No occurrence after this day: set with every rule (`ruleEndDay`), `null` for a single event. For the ICS feed. */
  repeatEndDay: date("repeat_end_day", { mode: "string" }),
  /** How long before its start the event (every occurrence) reminds: `src/modules/notifications/reminder.ts`. `null` = the default. */
  reminderMinutes: smallint("reminder_minutes"),
  /** When the day, the start, the rule or the reminder last changed (trigger `calendar_event_schedule`), as in tasks. */
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  /** Grows with every change of the series or of one of its occurrences; a form saved against an older one is refused. */
  revision: integer("revision").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("calendar_events_household_day_idx").on(table.householdId, table.day),
  index("calendar_events_owner_day_idx").on(table.ownerUserId, table.day),
  check("calendar_event_visibility", sql`${table.visibility} IN ('shared', 'private')`),
  check("calendar_event_shared_household", sql`${table.visibility} = 'private' OR ${table.householdId} IS NOT NULL`),
  check("calendar_event_day_range", sql`${table.day} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("calendar_event_time_order", sql`${table.endTime} IS NULL OR (${table.startTime} IS NOT NULL AND ${table.endTime} > ${table.startTime})`),
  check("calendar_event_start_minute", sql`${table.startTime} < '24:00' AND EXTRACT(SECOND FROM ${table.startTime}) = 0`),
  check("calendar_event_end_minute", sql`${table.endTime} < '24:00' AND EXTRACT(SECOND FROM ${table.endTime}) = 0`),
  check("calendar_event_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 120 AND ${table.title} !~ '^[[:space:]]|[[:space:]]$'`),
  check("calendar_event_location_length", sql`char_length(${table.location}) <= 120`),
  check("calendar_event_reminder_minutes", sql`${table.reminderMinutes} BETWEEN -1 AND 10080`),
  check("calendar_event_note_length", sql`char_length(${table.note}) <= 500`),
  check("calendar_event_repeat_frequency", sql`${table.repeatFrequency} IN ('daily', 'weekly', 'monthly', 'yearly')`),
  check("calendar_event_repeat_interval", sql`${table.repeatInterval} BETWEEN 1 AND 99 AND (${table.repeatFrequency} IS NOT NULL OR ${table.repeatInterval} = 1)`),
  // Weekly needs weekdays, and the first day is always one of them.
  check("calendar_event_repeat_weekdays", sql`(${table.repeatFrequency} IS NOT DISTINCT FROM 'weekly') = (${table.repeatWeekdays} IS NOT NULL)
    AND ${table.repeatWeekdays} BETWEEN 1 AND 127
    AND ${table.repeatWeekdays} & (1 << (EXTRACT(ISODOW FROM ${table.day})::int - 1)) <> 0`),
  // "Ostatni piątek" starts on the last such weekday of its month.
  check("calendar_event_repeat_monthly", sql`(${table.repeatFrequency} IS NOT DISTINCT FROM 'monthly') = (${table.repeatMonthly} IS NOT NULL)
    AND ${table.repeatMonthly} IN ('day', 'weekday', 'last_weekday')
    AND (${table.repeatMonthly} <> 'last_weekday' OR EXTRACT(MONTH FROM ${table.day} + 7) <> EXTRACT(MONTH FROM ${table.day}))`),
  check("calendar_event_repeat_end", sql`(${table.repeatUntil} IS NULL OR ${table.repeatCount} IS NULL)
    AND (${table.repeatFrequency} IS NOT NULL OR (${table.repeatUntil} IS NULL AND ${table.repeatCount} IS NULL))`),
  check("calendar_event_repeat_until", sql`${table.repeatUntil} BETWEEN ${table.day} AND '2100-12-31'`),
  check("calendar_event_repeat_count", sql`${table.repeatCount} BETWEEN 1 AND 999`),
  check("calendar_event_repeat_end_day", sql`(${table.repeatFrequency} IS NULL) = (${table.repeatEndDay} IS NULL)
    AND ${table.repeatEndDay} BETWEEN ${table.day} AND '2100-12-31'`),
  index("calendar_events_repeat_end_day_idx").on(table.repeatEndDay),
]);

/**
 * One occurrence of a repeating event changed or taken away ("Tylko to wydarzenie"): RECURRENCE-ID and EXDATE.
 * `occurrence_day` is the rule's date; a changed occurrence keeps a full copy of its fields (it may move to `day`).
 * Visibility and household come from the series, and so does access (RLS through the series' own policy).
 */
export const calendarEventExceptions = pgTable("calendar_event_exceptions", {
  eventId: uuid("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  occurrenceDay: date("occurrence_day", { mode: "string" }).notNull(),
  cancelled: boolean("cancelled").notNull(),
  day: date("day", { mode: "string" }),
  startTime: time("start_time"),
  endTime: time("end_time"),
  title: text("title"),
  location: text("location"),
  note: text("note"),
  /** As in the event, for this occurrence's own day and start. */
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ name: "calendar_event_exceptions_pk", columns: [table.eventId, table.occurrenceDay] }),
  index("calendar_event_exceptions_day_idx").on(table.day),
  check("calendar_event_exception_shape", sql`CASE WHEN ${table.cancelled}
    THEN ${table.day} IS NULL AND ${table.startTime} IS NULL AND ${table.endTime} IS NULL AND ${table.title} IS NULL AND ${table.location} IS NULL AND ${table.note} IS NULL
    ELSE ${table.day} IS NOT NULL AND ${table.title} IS NOT NULL END`),
  check("calendar_event_exception_day_range", sql`${table.occurrenceDay} BETWEEN '2000-01-01' AND '2100-12-31' AND ${table.day} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("calendar_event_exception_time_order", sql`${table.endTime} IS NULL OR (${table.startTime} IS NOT NULL AND ${table.endTime} > ${table.startTime})`),
  check("calendar_event_exception_start_minute", sql`${table.startTime} < '24:00' AND EXTRACT(SECOND FROM ${table.startTime}) = 0`),
  check("calendar_event_exception_end_minute", sql`${table.endTime} < '24:00' AND EXTRACT(SECOND FROM ${table.endTime}) = 0`),
  check("calendar_event_exception_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 120 AND ${table.title} !~ '^[[:space:]]|[[:space:]]$'`),
  check("calendar_event_exception_location_length", sql`char_length(${table.location}) <= 120`),
  check("calendar_event_exception_note_length", sql`char_length(${table.note}) <= 500`),
]);

/**
 * A person's private subscription link to their calendar (ICS feed, `/kalendarz/ics/<token>`), at most one per person.
 * Only the SHA-256 of the token is kept (hex), so a copy of the database opens no feed. "Wyłącz link" deletes the row,
 * "Utwórz nowy link" replaces the hash. The feed route has no session: it finds the person through
 * `public.calendar_feed_user(hash)` and then reads their events as them, under RLS.
 */
export const calendarFeeds = pgTable("calendar_feeds", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique("calendar_feeds_token_hash_unique"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  /** Written at most once an hour by the feed route. */
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
}, (table) => [
  check("calendar_feed_token_hash", sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
]);
