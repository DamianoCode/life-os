import { sql } from "drizzle-orm";
import { check, date, index, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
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

export const tasks = pgTable("tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskListId: uuid("task_list_id").notNull().references(() => taskLists.id),
  title: text("title").notNull(),
  status: taskStatus("status").default("TODO").notNull(),
  plannedFor: date("planned_for"),
  assignedUserId: text("assigned_user_id").references(() => user.id),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("tasks_list_planned_status_idx").on(table.taskListId, table.plannedFor, table.status),
  check("task_title_length", sql`char_length(btrim(${table.title})) BETWEEN 1 AND 160`),
  check("task_completion_consistent", sql`(${table.status} = 'DONE') = (${table.completedAt} IS NOT NULL)`),
]);
