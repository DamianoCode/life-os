import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { ingredientUnits } from "../modules/kitchen/vocabulary";
import { packageUnits, pantryLocations } from "../modules/pantry/vocabulary";
import { organization, user } from "./auth-schema";

const units = sql.raw(ingredientUnits.map((unit) => `'${unit}'`).join(", "));
const locations = sql.raw(pantryLocations.map((location) => `'${location}'`).join(", "));
const contents = sql.raw(packageUnits.map((unit) => `'${unit}'`).join(", "));

/** One row is one batch of a product: name + unit with an optional expiry date and an optional size of one package ("2 opak. po 500 g"). */
export const pantryItems = pgTable("pantry_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  name: text("name").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3, mode: "number" }).notNull(),
  unit: text("unit", { enum: ingredientUnits }),
  packageQuantity: numeric("package_quantity", { precision: 10, scale: 3, mode: "number" }),
  packageUnit: text("package_unit", { enum: packageUnits }),
  location: text("location", { enum: pantryLocations }).default("szafka").notNull(),
  expiresOn: date("expires_on", { mode: "string" }),
  revision: integer("revision").notNull().default(0),
  addedByUserId: text("added_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("pantry_items_household_expiry_idx").on(table.householdId, table.expiresOn),
  check("pantry_item_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 120`),
  check("pantry_item_quantity_nonnegative", sql`${table.quantity} >= 0 AND ${table.quantity} <> 'NaN'::numeric`),
  check("pantry_item_unit", sql`${table.unit} IN (${units})`),
  check("pantry_item_package_quantity_positive", sql`${table.packageQuantity} > 0 AND ${table.packageQuantity} <> 'NaN'::numeric`),
  check("pantry_item_package_unit", sql`${table.packageUnit} IN (${contents})`),
  check("pantry_item_package_complete", sql`(${table.packageQuantity} IS NULL) = (${table.packageUnit} IS NULL)`),
  check("pantry_item_package_counted", sql`${table.packageQuantity} IS NULL OR ${table.unit} IS NULL OR ${table.unit} IN ('szt', 'opak')`),
  check("pantry_item_expires_on_range", sql`${table.expiresOn} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("pantry_item_location", sql`${table.location} IN (${locations})`),
]);

export const pantryOperations = pgTable("pantry_operations", {
  requestKey: uuid("request_key").primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  kind: text("kind", { enum: ["review", "transfer"] }).notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("pantry_operation_kind", sql`${table.kind} IN ('review', 'transfer')`),
]);
