import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, check, date, foreignKey, index, pgEnum, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { monthlyModes, repeatFrequencies } from "../modules/calendar/recurrence";
import { taskRepeatModes } from "../modules/tasks/repeat";
import { organization, user } from "./auth-schema";

export const taskStatus = pgEnum("task_status", ["TODO", "IN_PROGRESS", "DONE"]);

export const taskLists = pgTable("task_lists", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerUserId: text("owner_user_id").unique().references(() => user.id),
  householdId: text("household_id").unique().references(() => organization.id),
  title: text("title").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("task_list_one_owner", sql`num_nonnulls(${table.ownerUserId}, ${table.householdId}) = 1`),
]);

/**
 * How a task repeats. The title, the person and the day live on the tasks themselves: a series has at most one open task
 * (its current occurrence) and its completed ones are the history. Completing an occurrence copies it into the next.
 * `calendar`: a rule counted from `start_day` (see `src/modules/calendar/recurrence.ts`), with an optional end.
 * `completion`: every N days, weeks or months after the day it was really done; no start day and no end.
 */
export const taskSeries = pgTable("task_series", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskListId: uuid("task_list_id").notNull().references(() => taskLists.id),
  repeatMode: text("repeat_mode", { enum: taskRepeatModes }).notNull(),
  startDay: date("start_day", { mode: "string" }),
  repeatFrequency: text("repeat_frequency", { enum: repeatFrequencies }).notNull(),
  repeatInterval: smallint("repeat_interval").default(1).notNull(),
  /** Weekly by the calendar: bit 0 Monday … bit 6 Sunday. */
  repeatWeekdays: smallint("repeat_weekdays"),
  repeatMonthly: text("repeat_monthly", { enum: monthlyModes }),
  repeatUntil: date("repeat_until", { mode: "string" }),
  repeatCount: smallint("repeat_count"),
  /**
   * Set when the rule has no further day. A series that has neither this nor an open task was completed by an app
   * version from before recurring tasks (a rolled back deployment); the next read gives it its next occurrence.
   */
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // The target of the tasks' foreign key, so a task and its series are always in the same list.
  unique("task_series_id_list_unique").on(table.id, table.taskListId),
  index("task_series_list_idx").on(table.taskListId),
  check("task_series_mode", sql`${table.repeatMode} IN ('calendar', 'completion')
    AND (${table.repeatMode} = 'calendar') = (${table.startDay} IS NOT NULL)`),
  check("task_series_frequency", sql`${table.repeatFrequency} IN ('daily', 'weekly', 'monthly', 'yearly')
    AND (${table.repeatMode} = 'calendar' OR ${table.repeatFrequency} <> 'yearly')`),
  check("task_series_interval", sql`${table.repeatInterval} BETWEEN 1 AND 99`),
  check("task_series_start_day", sql`${table.startDay} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("task_series_weekdays", sql`(${table.repeatMode} = 'calendar' AND ${table.repeatFrequency} = 'weekly') = (${table.repeatWeekdays} IS NOT NULL)
    AND ${table.repeatWeekdays} BETWEEN 1 AND 127
    AND ${table.repeatWeekdays} & (1 << (EXTRACT(ISODOW FROM ${table.startDay})::int - 1)) <> 0`),
  check("task_series_monthly", sql`(${table.repeatMode} = 'calendar' AND ${table.repeatFrequency} = 'monthly') = (${table.repeatMonthly} IS NOT NULL)
    AND ${table.repeatMonthly} IN ('day', 'weekday', 'last_weekday')
    AND (${table.repeatMonthly} <> 'last_weekday' OR EXTRACT(MONTH FROM ${table.startDay} + 7) <> EXTRACT(MONTH FROM ${table.startDay}))`),
  check("task_series_end", sql`(${table.repeatUntil} IS NULL OR ${table.repeatCount} IS NULL)
    AND (${table.repeatMode} = 'calendar' OR (${table.repeatUntil} IS NULL AND ${table.repeatCount} IS NULL))
    AND ${table.repeatUntil} BETWEEN ${table.startDay} AND '2100-12-31'
    AND ${table.repeatCount} BETWEEN 1 AND 999`),
]);

export const tasks = pgTable("tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskListId: uuid("task_list_id").notNull().references(() => taskLists.id),
  title: text("title").notNull(),
  status: taskStatus("status").default("TODO").notNull(),
  plannedFor: date("planned_for"),
  assignedUserId: text("assigned_user_id").references(() => user.id),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  /** Who completed it; written only by the trigger `task_completed_by` (older completions have none). */
  completedByUserId: text("completed_by_user_id").references(() => user.id),
  /** The series this task is an occurrence of; `null` for an ordinary task. */
  seriesId: uuid("series_id"),
  /** The rule's day of this occurrence; `plannedFor` differs when only this one was moved. `null` in `completion` series. */
  seriesDay: date("series_day", { mode: "string" }),
  /** The occurrence whose completion created this one. */
  previousTaskId: uuid("previous_task_id").references((): AnyPgColumn => tasks.id, { onDelete: "set null" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("tasks_list_planned_status_idx").on(table.taskListId, table.plannedFor, table.status),
  index("tasks_list_completed_idx").on(table.taskListId, table.completedAt),
  index("tasks_series_completed_idx").on(table.seriesId, table.completedAt),
  // Never two open occurrences of a series, and never two created by one completion, however many requests race.
  uniqueIndex("tasks_series_open_unique").on(table.seriesId).where(sql`${table.status} <> 'DONE'`),
  uniqueIndex("tasks_previous_task_unique").on(table.previousTaskId),
  // ON DELETE SET NULL (series_id) in the migration (Drizzle cannot say it): the list stays, history becomes ordinary tasks.
  foreignKey({
    name: "tasks_series_fk", columns: [table.seriesId, table.taskListId], foreignColumns: [taskSeries.id, taskSeries.taskListId],
  }).onDelete("set null"),
  check("task_title_length", sql`char_length(btrim(${table.title})) BETWEEN 1 AND 160`),
  check("task_completion_consistent", sql`(${table.status} = 'DONE') = (${table.completedAt} IS NOT NULL)`),
]);
