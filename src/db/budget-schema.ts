import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, integer, pgEnum, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { categoryCodes } from "../modules/budget/plan";
import { organization } from "./auth-schema";

export const budgetCategory = pgEnum("budget_category", categoryCodes);

export const budgetMonths = pgTable("budget_months", {
  householdId: text("household_id").notNull().references(() => organization.id),
  month: date("month").notNull(),
  revision: integer("revision").notNull().default(1),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.month] }),
  check("budget_month_start", sql`extract(day from ${table.month}) = 1`),
  check("budget_month_revision_positive", sql`${table.revision} > 0`),
]);

export const budgetLines = pgTable("budget_lines", {
  householdId: text("household_id").notNull(),
  month: date("month").notNull(),
  category: budgetCategory("category").notNull(),
  plannedMinor: bigint("planned_minor", { mode: "bigint" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.month, table.category] }),
  foreignKey({
    name: "budget_lines_month_fk",
    columns: [table.householdId, table.month],
    foreignColumns: [budgetMonths.householdId, budgetMonths.month],
  }),
  check("budget_line_nonnegative", sql`${table.plannedMinor} >= 0`),
]);

export const monthlyContributionPlans = pgTable("monthly_contribution_plans", {
  householdId: text("household_id").notNull(),
  month: date("month").notNull(),
  // The participant remains identifiable in a saved plan after membership is removed.
  participantUserId: text("participant_user_id").notNull(),
  participantName: text("participant_name").notNull(),
  plannedMinor: bigint("planned_minor", { mode: "bigint" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.month, table.participantUserId] }),
  foreignKey({
    name: "monthly_contribution_plans_month_fk",
    columns: [table.householdId, table.month],
    foreignColumns: [budgetMonths.householdId, budgetMonths.month],
  }),
  check("budget_contribution_nonnegative", sql`${table.plannedMinor} >= 0`),
]);
