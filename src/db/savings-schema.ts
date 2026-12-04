import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organization } from "./auth-schema";
import { expenses } from "./expense-schema";

export const savingsGoals = pgTable("savings_goals", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  title: text("title").notNull(),
  targetMinor: bigint("target_minor", { mode: "bigint" }).notNull(),
  // Kept in sync with savings_goal_events; the sum over goals equals shared_cash reserved_minor.
  reservedMinor: bigint("reserved_minor", { mode: "bigint" }).notNull().default(sql`0`),
  actorUserId: text("actor_user_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("savings_goals_household_id_unique").on(table.householdId, table.id),
  unique("savings_goals_request_unique").on(table.householdId, table.actorUserId, table.requestKey),
  check("savings_goals_title_length", sql`char_length(btrim(${table.title})) BETWEEN 1 AND 160`),
  check("savings_goals_target_positive", sql`${table.targetMinor} > 0`),
  check("savings_goals_reserved_nonnegative", sql`${table.reservedMinor} >= 0`),
]);

export const savingsGoalPlans = pgTable("savings_goal_plans", {
  householdId: text("household_id").notNull(),
  goalId: uuid("goal_id").notNull(),
  month: date("month").notNull(),
  plannedMinor: bigint("planned_minor", { mode: "bigint" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.goalId, table.month] }),
  foreignKey({
    name: "savings_goal_plans_goal_fk",
    columns: [table.householdId, table.goalId],
    foreignColumns: [savingsGoals.householdId, savingsGoals.id],
  }),
  check("savings_goal_plans_month_start", sql`extract(day from ${table.month}) = 1`),
  check("savings_goal_plans_nonnegative", sql`${table.plannedMinor} >= 0`),
]);

/** Append-only reservation history. `amount_minor` is signed: positive reserves, negative releases or spends. */
export const savingsGoalEvents = pgTable("savings_goal_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull(),
  goalId: uuid("goal_id").notNull(),
  kind: text("kind").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  expenseId: uuid("expense_id"),
  actorUserId: text("actor_user_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // Reserve and release share one request key space, so a retry with a changed kind is a conflict, not a new event.
  uniqueIndex("savings_goal_events_request_unique").on(table.householdId, table.actorUserId, table.requestKey)
    .where(sql`${table.kind} <> 'purchase'`),
  unique("savings_goal_events_expense_unique").on(table.householdId, table.expenseId),
  index("savings_goal_events_goal_idx").on(table.householdId, table.goalId),
  foreignKey({
    name: "savings_goal_events_goal_fk",
    columns: [table.householdId, table.goalId],
    foreignColumns: [savingsGoals.householdId, savingsGoals.id],
  }),
  foreignKey({
    name: "savings_goal_events_expense_fk",
    columns: [table.householdId, table.expenseId],
    foreignColumns: [expenses.householdId, expenses.id],
  }),
  check("savings_goal_events_shape", sql`
    (${table.kind} = 'reserve' AND ${table.amountMinor} > 0 AND ${table.expenseId} IS NULL)
    OR (${table.kind} = 'release' AND ${table.amountMinor} < 0 AND ${table.expenseId} IS NULL)
    OR (${table.kind} = 'purchase' AND ${table.amountMinor} < 0 AND ${table.expenseId} IS NOT NULL)
  `),
]);
