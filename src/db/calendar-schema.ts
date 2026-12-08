import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { calendarEventVisibilities } from "../modules/calendar/types";
import { organization, user } from "./auth-schema";

export const calendarEvents = pgTable("calendar_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").references(() => organization.id),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id),
  visibility: text("visibility", { enum: calendarEventVisibilities }).notNull(),
  day: date("day", { mode: "string" }).notNull(),
  startTime: time("start_time"),
  endTime: time("end_time"),
  title: text("title").notNull(),
  location: text("location"),
  note: text("note"),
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
  check("calendar_event_note_length", sql`char_length(${table.note}) <= 500`),
]);
