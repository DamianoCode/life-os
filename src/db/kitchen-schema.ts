import { sql } from "drizzle-orm";
import { boolean, check, customType, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { aisleIds, ingredientUnits } from "../modules/kitchen/vocabulary";
import { organization, user } from "./auth-schema";
import { expenses } from "./expense-schema";
import { photoLimits } from "../modules/kitchen/photo/limits";

const units = sql.raw(ingredientUnits.map((unit) => `'${unit}'`).join(", "));
const aisles = sql.raw(aisleIds.map((aisle) => `'${aisle}'`).join(", "));

export const recipes = pgTable("recipes", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  title: text("title").notNull(),
  servings: integer("servings").notNull(),
  prepMinutes: integer("prep_minutes"),
  instructions: text("instructions").notNull(),
  sourceUrl: text("source_url"),
  /** Cookbook the recipe comes from, e.g. read from a PDF ("Książka, s. N"). */
  sourceBook: text("source_book"),
  sourcePage: integer("source_page"),
  /** `source_page` is the page of the PDF file, not the book's printed number ("s. N pliku"). */
  sourcePageInFile: boolean("source_page_in_file").default(false).notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("recipes_household_idx").on(table.householdId),
  // The target of `recipe_photos_recipe_fk`, which keeps a photo in its recipe's household.
  unique("recipes_household_id_unique").on(table.householdId, table.id),
  check("recipe_title_length", sql`char_length(btrim(${table.title})) >= 1 AND char_length(${table.title}) <= 120`),
  check("recipe_servings_range", sql`${table.servings} BETWEEN 1 AND 50`),
  check("recipe_prep_minutes_range", sql`${table.prepMinutes} BETWEEN 1 AND 1440`),
  check("recipe_instructions_length", sql`char_length(${table.instructions}) <= 20000`),
  check("recipe_source_url", sql`char_length(${table.sourceUrl}) <= 2000 AND ${table.sourceUrl} ~* '^https?://[^[:space:]]+$'`),
  check("recipe_source_book", sql`${table.sourceBook} = btrim(${table.sourceBook}) AND char_length(${table.sourceBook}) BETWEEN 1 AND 200`),
  check("recipe_source_page_range", sql`${table.sourcePage} BETWEEN 1 AND 10000`),
]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/**
 * The one photo of a recipe, stored as checked JPEGs (`photo/jpeg.ts`). A new photo is a new row with a new `id`, never an
 * update (the application's role has no such right): the browser keeps the picture under its id for days. Lists read only
 * the id. Together at most `photoLimits.householdBytes` per household, counted by the database from `bytes` (migration 0039).
 */
export const recipePhotos = pgTable("recipe_photos", {
  recipeId: uuid("recipe_id").primaryKey(),
  householdId: text("household_id").notNull(),
  id: uuid("id").defaultRandom().notNull(),
  photo: bytea("photo").notNull(),
  thumbnail: bytea("thumbnail").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  bytes: integer("bytes").notNull().generatedAlwaysAs(sql`octet_length(photo) + octet_length(thumbnail)`),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("recipe_photos_id_unique").on(table.id),
  foreignKey({
    name: "recipe_photos_recipe_fk",
    columns: [table.householdId, table.recipeId],
    foreignColumns: [recipes.householdId, recipes.id],
  }).onDelete("cascade"),
  check("recipe_photo_size", sql`octet_length(${table.photo}) BETWEEN 1 AND ${sql.raw(String(photoLimits.photo.maxBytes))}`),
  check("recipe_photo_thumbnail_size", sql`octet_length(${table.thumbnail}) BETWEEN 1 AND ${sql.raw(String(photoLimits.thumbnail.maxBytes))}`),
  check("recipe_photo_dimensions", sql`${table.width} BETWEEN 1 AND ${sql.raw(String(photoLimits.photo.maxSide))} AND ${table.height} BETWEEN 1 AND ${sql.raw(String(photoLimits.photo.maxSide))}`),
]);

/**
 * One saved cookbook import (`POST /przepisy/import/zapis`): the idempotency key of the save, so a repeated
 * request does not add the recipes twice, and what it saved, so the repeat can say so.
 */
export const cookbookImports = pgTable("cookbook_imports", {
  requestKey: uuid("request_key").primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  sourceBook: text("source_book").notNull(),
  recipeCount: integer("recipe_count").notNull(),
  /** SHA-256 of what was saved: a repeat with the same key but other recipes is refused, not taken as done. */
  contentHash: text("content_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("cookbook_import_source_book", sql`${table.sourceBook} = btrim(${table.sourceBook}) AND char_length(${table.sourceBook}) BETWEEN 1 AND 200`),
  check("cookbook_import_recipe_count", sql`${table.recipeCount} >= 1`),
  check("cookbook_import_content_hash", sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
]);

export const recipeIngredients = pgTable("recipe_ingredients", {
  id: uuid("id").defaultRandom().primaryKey(),
  recipeId: uuid("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3, mode: "number" }),
  unit: text("unit", { enum: ingredientUnits }),
  name: text("name").notNull(),
  shoppingName: text("shopping_name"),
  note: text("note"),
  usuallyAtHome: boolean("usually_at_home").default(false).notNull(),
}, (table) => [
  unique("recipe_ingredient_position_unique").on(table.recipeId, table.position),
  check("recipe_ingredient_position_nonnegative", sql`${table.position} >= 0`),
  check("recipe_ingredient_quantity_positive", sql`${table.quantity} > 0 AND ${table.quantity} <> 'NaN'::numeric`),
  check("recipe_ingredient_unit", sql`${table.unit} IN (${units})`),
  check("recipe_ingredient_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 120`),
  check("recipe_ingredient_shopping_name_length", sql`${table.shoppingName} = btrim(${table.shoppingName})
    AND char_length(${table.shoppingName}) BETWEEN 1 AND 120`),
  check("recipe_ingredient_note_length", sql`char_length(${table.note}) <= 200`),
]);

export const shoppingListItems = pgTable("shopping_list_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  name: text("name").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3, mode: "number" }),
  unit: text("unit", { enum: ingredientUnits }),
  aisle: text("aisle", { enum: aisleIds }).default("inne").notNull(),
  checked: boolean("checked").default(false).notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  transferredAt: timestamp("transferred_at", { withTimezone: true }),
  /**
   * The expense this bought item was settled with ("Zapisz wydatek"). Only on checked items: un-ticking clears it.
   * The foreign key stays inside the household and sets only this column to null (migration 0023).
   */
  expenseId: uuid("expense_id"),
  /**
   * What the receipt says was bought ("Z paragonu": 2 szt where the list said nothing), suggested by "Przenieś do
   * zapasów" before the list's own quantity. Read by the model, so only kept within the list's limits; only on checked
   * items, un-ticking clears it (migration 0024). The list's `quantity` stays as written.
   */
  boughtQuantity: numeric("bought_quantity", { precision: 10, scale: 3, mode: "number" }),
  boughtUnit: text("bought_unit", { enum: ingredientUnits }),
  addedByUserId: text("added_by_user_id").notNull().references(() => user.id),
  recipeId: uuid("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("shopping_list_household_checked_aisle_idx").on(table.householdId, table.checked, table.aisle),
  check("shopping_item_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 120`),
  check("shopping_item_quantity_positive", sql`${table.quantity} > 0 AND ${table.quantity} <> 'NaN'::numeric`),
  check("shopping_item_unit", sql`${table.unit} IN (${units})`),
  check("shopping_item_aisle", sql`${table.aisle} IN (${aisles})`),
  check("shopping_item_checked_consistent", sql`${table.checked} = (${table.checkedAt} IS NOT NULL)`),
  check("shopping_item_expense_checked", sql`${table.expenseId} IS NULL OR ${table.checked}`),
  check("shopping_item_bought_quantity_positive", sql`${table.boughtQuantity} > 0 AND ${table.boughtQuantity} <> 'NaN'::numeric`),
  check("shopping_item_bought_unit", sql`${table.boughtUnit} IN (${units})`),
  check("shopping_item_bought_unit_quantity", sql`${table.boughtUnit} IS NULL OR ${table.boughtQuantity} IS NOT NULL`),
  check("shopping_item_bought_checked", sql`${table.boughtQuantity} IS NULL OR ${table.checked}`),
  foreignKey({
    name: "shopping_list_items_expense_fk",
    columns: [table.householdId, table.expenseId],
    foreignColumns: [expenses.householdId, expenses.id],
  }).onDelete("set null"),
  index("shopping_list_items_expense_idx").on(table.householdId, table.expenseId),
]);

/**
 * Changes a phone's queue has already saved (`POST /zakupy/zmiany`): the idempotency key of each, written in the same
 * transaction as the change, so one sent again after a lost answer is not applied twice. Also tells which row an item
 * added without a connection became. Kept `changeKeyDays` days (the database lets nobody delete a younger one).
 */
export const shoppingListChanges = pgTable("shopping_list_changes", {
  householdId: text("household_id").notNull().references(() => organization.id),
  /** Chosen by the phone; unique only within the household, so one household learns nothing about another's keys. */
  changeId: uuid("change_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id),
  /** The row it was applied to, perhaps deleted since (no foreign key on purpose); `null` for an addition taken back. */
  itemId: uuid("item_id"),
  /** An addition that made the row, rather than one summed into an existing row. */
  inserted: boolean("inserted").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.changeId] }),
  index("shopping_list_changes_age_idx").on(table.householdId, table.createdAt),
]);
