import { sql } from "drizzle-orm";
import { boolean, check, date, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { mealSlots } from "../modules/meal-plan/vocabulary";
import { reviewSteps, stepStatuses } from "../modules/week-review/vocabulary";
import { organization, user } from "./auth-schema";
import { recipes } from "./kitchen-schema";

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(", "));

/**
 * "Przegląd tygodnia": how far the review of one week has got. One row per household and week, shared by its members, or
 * per person without a household. It holds no copy of tasks, meals or shopping: those are changed where they live.
 */
export const weekReviews = pgTable("week_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").references(() => organization.id),
  ownerUserId: text("owner_user_id").references(() => user.id),
  /** Monday of the week being planned. */
  week: date("week", { mode: "string" }).notNull(),
  startedByUserId: text("started_by_user_id").notNull().references(() => user.id),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedByUserId: text("finished_by_user_id").references(() => user.id),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [
  unique("week_reviews_household_week_unique").on(table.householdId, table.week),
  unique("week_reviews_owner_week_unique").on(table.ownerUserId, table.week),
  check("week_review_one_owner", sql`num_nonnulls(${table.householdId}, ${table.ownerUserId}) = 1`),
  check("week_review_monday", sql`EXTRACT(ISODOW FROM ${table.week}) = 1 AND ${table.week} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("week_review_finished", sql`(${table.finishedAt} IS NULL) = (${table.finishedByUserId} IS NULL)`),
]);

/** A step gone through, by whom and when. Its own row, so two people finishing different steps never overwrite each other. */
export const weekReviewSteps = pgTable("week_review_steps", {
  reviewId: uuid("review_id").notNull().references(() => weekReviews.id, { onDelete: "cascade" }),
  step: text("step", { enum: reviewSteps }).notNull(),
  status: text("status", { enum: stepStatuses }).notNull(),
  userId: text("user_id").notNull().references(() => user.id),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ name: "week_review_steps_pk", columns: [table.reviewId, table.step] }),
  check("week_review_step", sql`${table.step} IN (${list(reviewSteps)})`),
  check("week_review_step_status", sql`${table.status} IN (${list(stepStatuses)})`),
]);

/**
 * A proposed dish somebody did not want on that meal ("Inne danie"), or the last one shown before they asked for none
 * (`closed`, "Usuń"). Proposals themselves are computed, not stored.
 */
export const weekReviewRejections = pgTable("week_review_rejections", {
  reviewId: uuid("review_id").notNull().references(() => weekReviews.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  slot: text("slot", { enum: mealSlots }).notNull(),
  recipeId: uuid("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
  closed: boolean("closed").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ name: "week_review_rejections_pk", columns: [table.reviewId, table.day, table.slot, table.recipeId] }),
  check("week_review_rejection_slot", sql`${table.slot} IN (${list(mealSlots)})`),
]);

/** "Nie w tym tygodniu": the last week a person does not want to be invited to. Theirs alone; the review stays open to all. */
export const weekReviewDismissals = pgTable("week_review_dismissals", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  week: date("week", { mode: "string" }).notNull(),
}, (table) => [
  check("week_review_dismissal_monday", sql`EXTRACT(ISODOW FROM ${table.week}) = 1`),
]);
