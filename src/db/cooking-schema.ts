import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { ingredientUnits } from "../modules/kitchen/vocabulary";
import { packageUnits, pantryLocations } from "../modules/pantry/vocabulary";
import { organization, user } from "./auth-schema";
import { recipes } from "./kitchen-schema";
import { mealPlanEntries } from "./meal-plan-schema";

const units = sql.raw(ingredientUnits.map((unit) => `'${unit}'`).join(", "));
const locations = sql.raw(pantryLocations.map((location) => `'${location}'`).join(", "));
const contents = sql.raw(packageUnits.map((unit) => `'${unit}'`).join(", "));

/**
 * A dish that was cooked. Undoing keeps the row and says who undid it, so the same form sent again after that still takes
 * nothing. The recipe and the planned dish may go; the title stays. Migration 0041 clears only the link then.
 */
export const cookedMeals = pgTable("cooked_meals", {
  /** Chosen by the form, so the same form sent twice is one cooking. */
  id: uuid("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  recipeId: uuid("recipe_id"),
  mealPlanEntryId: uuid("meal_plan_entry_id"),
  title: text("title").notNull(),
  servings: integer("servings").notNull(),
  cookedByUserId: text("cooked_by_user_id").notNull().references(() => user.id),
  cookedAt: timestamp("cooked_at", { withTimezone: true }).defaultNow().notNull(),
  undoneByUserId: text("undone_by_user_id").references(() => user.id),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
}, (table) => [
  unique("cooked_meals_household_id_unique").on(table.householdId, table.id),
  foreignKey({ name: "cooked_meals_recipe_fk", columns: [table.householdId, table.recipeId], foreignColumns: [recipes.householdId, recipes.id] }).onDelete("set null"),
  foreignKey({ name: "cooked_meals_entry_fk", columns: [table.householdId, table.mealPlanEntryId], foreignColumns: [mealPlanEntries.householdId, mealPlanEntries.id] }).onDelete("set null"),
  // A planned dish is cooked once until that is undone, whoever taps at the same moment.
  uniqueIndex("cooked_meals_entry_once_idx").on(table.householdId, table.mealPlanEntryId).where(sql`${table.undoneAt} IS NULL`),
  index("cooked_meals_recipe_idx").on(table.householdId, table.recipeId, table.cookedAt),
  check("cooked_meal_title_length", sql`char_length(btrim(${table.title})) >= 1 AND char_length(${table.title}) <= 120`),
  check("cooked_meal_servings_range", sql`${table.servings} BETWEEN 1 AND 50`),
  check("cooked_meal_undone", sql`(${table.undoneAt} IS NULL) = (${table.undoneByUserId} IS NULL)`),
]);

/** What a cooking took from one batch, with everything needed to put it back when the batch is gone. */
export const cookedMealItems = pgTable("cooked_meal_items", {
  cookedMealId: uuid("cooked_meal_id").notNull(),
  position: integer("position").notNull(),
  householdId: text("household_id").notNull(),
  /** The batch as it was called then; no foreign key, because an emptied batch is deleted. */
  batchId: uuid("batch_id").notNull(),
  name: text("name").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3, mode: "number" }).notNull(),
  unit: text("unit", { enum: ingredientUnits }),
  packageQuantity: numeric("package_quantity", { precision: 10, scale: 3, mode: "number" }),
  packageUnit: text("package_unit", { enum: packageUnits }),
  location: text("location", { enum: pantryLocations }).notNull(),
  expiresOn: date("expires_on", { mode: "string" }),
}, (table) => [
  primaryKey({ name: "cooked_meal_items_pk", columns: [table.cookedMealId, table.position] }),
  foreignKey({ name: "cooked_meal_items_meal_fk", columns: [table.householdId, table.cookedMealId], foreignColumns: [cookedMeals.householdId, cookedMeals.id] }),
  index("cooked_meal_items_household_idx").on(table.householdId),
  check("cooked_item_position_nonnegative", sql`${table.position} >= 0`),
  check("cooked_item_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 120`),
  check("cooked_item_quantity_positive", sql`${table.quantity} > 0 AND ${table.quantity} <> 'NaN'::numeric`),
  check("cooked_item_unit", sql`${table.unit} IN (${units})`),
  check("cooked_item_package_quantity_positive", sql`${table.packageQuantity} > 0 AND ${table.packageQuantity} <> 'NaN'::numeric`),
  check("cooked_item_package_unit", sql`${table.packageUnit} IN (${contents})`),
  check("cooked_item_package_complete", sql`(${table.packageQuantity} IS NULL) = (${table.packageUnit} IS NULL)`),
  check("cooked_item_location", sql`${table.location} IN (${locations})`),
]);
