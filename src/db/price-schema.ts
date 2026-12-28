import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { ingredientUnits } from "../modules/kitchen/vocabulary";
import { organization, user } from "./auth-schema";
import { expenses } from "./expense-schema";

const units = sql.raw(ingredientUnits.map((unit) => `'${unit}'`).join(", "));

/**
 * A receipt whose prices are kept: one row for its expense. The day comes from the expense and the shop is worked out
 * from its title and `seller` when read, so neither can drift away from the budget. A cancelled expense hides its prices.
 */
export const priceReceipts = pgTable("price_receipts", {
  householdId: text("household_id").notNull(),
  expenseId: uuid("expense_id").notNull(),
  /** The seller as the receipt was read; the person may have changed the expense's title since. */
  seller: text("seller"),
  /** The shop a person set for this one receipt; wins over everything else. */
  shop: text("shop"),
  recordedByUserId: text("recorded_by_user_id").notNull().references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.expenseId] }),
  foreignKey({ name: "price_receipts_expense_fk", columns: [table.householdId, table.expenseId], foreignColumns: [expenses.householdId, expenses.id] }),
  check("price_receipt_seller_length", sql`char_length(btrim(${table.seller})) >= 1 AND char_length(${table.seller}) <= 160`),
  check("price_receipt_shop_length", sql`char_length(btrim(${table.shop})) >= 1 AND char_length(${table.shop}) <= 60`),
]);

/** A product whose prices are compared; its names are in `price_product_names`. */
export const priceProducts = pgTable("price_products", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("price_products_household_id_unique").on(table.householdId, table.id),
  check("price_product_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 120`),
]);

/**
 * Which product a name means. Joining two products moves names, never prices, so it also holds for receipts to come,
 * and splitting them moves the name back.
 */
export const priceProductNames = pgTable("price_product_names", {
  householdId: text("household_id").notNull(),
  /** `productKey()`: the name without a package size, tolerant of Polish endings. */
  nameKey: text("name_key").notNull(),
  /** The name as first written. */
  label: text("label").notNull(),
  productId: uuid("product_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.nameKey] }),
  index("price_product_names_product_idx").on(table.householdId, table.productId),
  foreignKey({ name: "price_product_names_product_fk", columns: [table.householdId, table.productId], foreignColumns: [priceProducts.householdId, priceProducts.id] }),
  check("price_product_name_key_length", sql`char_length(${table.nameKey}) BETWEEN 1 AND 240`),
  check("price_product_label_length", sql`char_length(btrim(${table.label})) >= 1 AND char_length(${table.label}) <= 120`),
]);

/** One line of a receipt: what was paid for it, after its own discount. Prices per kg are worked out when read. */
export const priceEntries = pgTable("price_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull(),
  expenseId: uuid("expense_id").notNull(),
  /** The line's place on the receipt. */
  position: integer("position").notNull(),
  nameKey: text("name_key").notNull(),
  /** As printed; the package size is read from it. */
  receiptName: text("receipt_name").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3, mode: "number" }),
  unit: text("unit", { enum: ingredientUnits }),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
}, (table) => [
  unique("price_entries_position_unique").on(table.householdId, table.expenseId, table.position),
  index("price_entries_name_idx").on(table.householdId, table.nameKey),
  foreignKey({ name: "price_entries_receipt_fk", columns: [table.householdId, table.expenseId], foreignColumns: [priceReceipts.householdId, priceReceipts.expenseId] }),
  foreignKey({ name: "price_entries_name_fk", columns: [table.householdId, table.nameKey], foreignColumns: [priceProductNames.householdId, priceProductNames.nameKey] }),
  check("price_entry_position_nonnegative", sql`${table.position} >= 0`),
  check("price_entry_receipt_name_length", sql`char_length(btrim(${table.receiptName})) >= 1 AND char_length(${table.receiptName}) <= 120`),
  check("price_entry_quantity_positive", sql`${table.quantity} > 0 AND ${table.quantity} <> 'NaN'::numeric`),
  check("price_entry_unit", sql`${table.unit} IN (${units})`),
  check("price_entry_unit_quantity", sql`${table.unit} IS NULL OR ${table.quantity} IS NOT NULL`),
  check("price_entry_amount", sql`${table.amountMinor} BETWEEN 1 AND 99999999999999`),
]);

/** A person's correction of a shop's name, for every receipt from it, also future ones. */
export const priceShopNames = pgTable("price_shop_names", {
  householdId: text("household_id").notNull().references(() => organization.id),
  /** `shopKey()` of the name the app worked out. */
  shopKey: text("shop_key").notNull(),
  name: text("name").notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.shopKey] }),
  check("price_shop_key_length", sql`char_length(${table.shopKey}) BETWEEN 1 AND 240`),
  check("price_shop_name_length", sql`char_length(btrim(${table.name})) >= 1 AND char_length(${table.name}) <= 60`),
]);
