import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { mealSlots } from "../modules/meal-plan/vocabulary";
import { organization, user } from "./auth-schema";
import { recipes } from "./kitchen-schema";

const slots = sql.raw(mealSlots.map((slot) => `'${slot}'`).join(", "));

export const mealPlanImports = pgTable("meal_plan_imports", {
  requestKey: uuid("request_key").primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mealPlanEntries = pgTable("meal_plan_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  day: date("day", { mode: "string" }).notNull(),
  slot: text("slot", { enum: mealSlots }).notNull(),
  position: integer("position").notNull(),
  recipeId: uuid("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  servings: integer("servings").notNull(),
  note: text("note"),
  addedToListAt: timestamp("added_to_list_at", { withTimezone: true }),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // The target of `cooked_meals_entry_fk`, which keeps a cooking in its dish's household.
  unique("meal_plan_entries_household_id_unique").on(table.householdId, table.id),
  index("meal_plan_household_day_slot_position_idx").on(table.householdId, table.day, table.slot, table.position),
  check("meal_plan_day_range", sql`${table.day} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("meal_plan_slot", sql`${table.slot} IN (${slots})`),
  check("meal_plan_position_nonnegative", sql`${table.position} >= 0`),
  check("meal_plan_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 120 AND ${table.title} !~ '^[[:space:]]|[[:space:]]$'`),
  check("meal_plan_servings_range", sql`${table.servings} BETWEEN 1 AND 50`),
  check("meal_plan_note_length", sql`char_length(${table.note}) <= 200`),
]);
