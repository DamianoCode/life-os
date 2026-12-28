import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, foreignKey, index, integer, pgTable, primaryKey, smallint, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth-schema";
import { budgetCategory } from "./budget-schema";
import { expenses } from "./expense-schema";

/** A bill that comes back (rent, electricity, a subscription). Its amount and schedule live in versions, so a change keeps history. */
export const recurringBills = pgTable("recurring_bills", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  name: text("name").notNull(),
  category: budgetCategory("category").notNull(),
  // Who usually pays: a member's id, or NULL for the shared pool. Not a foreign key: the bill outlives a membership.
  payerUserId: text("payer_user_id"),
  note: text("note"),
  /** The day the bill was added in Warsaw; terms before it never exist, so a new bill starts without arrears. */
  createdOn: date("created_on").notNull().default(sql`(now() AT TIME ZONE 'Europe/Warsaw')::date`),
  /** No term falls after this day. */
  lastDay: date("last_day"),
  revision: integer("revision").notNull().default(1),
  createdByUserId: text("created_by_user_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("recurring_bills_household_id_unique").on(table.householdId, table.id),
  unique("recurring_bills_request_unique").on(table.householdId, table.createdByUserId, table.requestKey),
  check("recurring_bills_name_length", sql`char_length(btrim(${table.name})) BETWEEN 1 AND 160`),
  check("recurring_bills_note_length", sql`char_length(${table.note}) BETWEEN 1 AND 500`),
  check("recurring_bills_last_day", sql`${table.lastDay} BETWEEN '2000-01-01' AND '2100-12-31'`),
  check("recurring_bills_revision_positive", sql`${table.revision} > 0`),
]);

/**
 * Amount and schedule in force from `from_month` until the next version. A term is identified by its month (at most one
 * per month): the bill is due on `due_day`, or on the last day of a shorter month.
 */
export const recurringBillVersions = pgTable("recurring_bill_versions", {
  householdId: text("household_id").notNull(),
  billId: uuid("bill_id").notNull(),
  fromMonth: date("from_month").notNull(),
  firstMonth: date("first_month").notNull(),
  intervalMonths: smallint("interval_months").notNull(),
  dueDay: smallint("due_day").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  /** The amount is an estimate; the real one is typed in when paying. */
  variable: boolean("variable").notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.billId, table.fromMonth] }),
  foreignKey({
    name: "recurring_bill_versions_bill_fk",
    columns: [table.householdId, table.billId],
    foreignColumns: [recurringBills.householdId, recurringBills.id],
  }),
  check("recurring_bill_versions_months", sql`extract(day from ${table.fromMonth}) = 1 AND extract(day from ${table.firstMonth}) = 1
    AND ${table.firstMonth} >= ${table.fromMonth} AND ${table.fromMonth} >= '2000-01-01' AND ${table.firstMonth} <= '2100-12-01'`),
  check("recurring_bill_versions_interval", sql`${table.intervalMonths} BETWEEN 1 AND 12`),
  check("recurring_bill_versions_due_day", sql`${table.dueDay} BETWEEN 1 AND 31`),
  check("recurring_bill_versions_amount", sql`${table.amountMinor} BETWEEN 1 AND 99999999999999`),
]);

/** What happened to a term: paid (with its expense) or skipped. No row: still to be paid. Written only by database functions. */
export const recurringBillSettlements = pgTable("recurring_bill_settlements", {
  householdId: text("household_id").notNull(),
  billId: uuid("bill_id").notNull(),
  termMonth: date("term_month").notNull(),
  dueOn: date("due_on").notNull(),
  status: text("status", { enum: ["paid", "skipped"] }).notNull(),
  expenseId: uuid("expense_id"),
  /** The expense was already in the budget and a person attached it; it can be detached again. */
  linked: boolean("linked").notNull().default(false),
  actorUserId: text("actor_user_id").notNull(),
  requestKey: uuid("request_key"),
  settledAt: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // The one guard against paying a term twice, whoever and however often taps.
  primaryKey({ columns: [table.householdId, table.billId, table.termMonth] }),
  unique("recurring_bill_settlements_expense_unique").on(table.householdId, table.expenseId),
  foreignKey({
    name: "recurring_bill_settlements_bill_fk",
    columns: [table.householdId, table.billId],
    foreignColumns: [recurringBills.householdId, recurringBills.id],
  }),
  foreignKey({
    name: "recurring_bill_settlements_expense_fk",
    columns: [table.householdId, table.expenseId],
    foreignColumns: [expenses.householdId, expenses.id],
  }),
  index("recurring_bill_settlements_due_idx").on(table.householdId, table.dueOn),
  check("recurring_bill_settlements_term", sql`extract(day from ${table.termMonth}) = 1
    AND ${table.dueOn} >= ${table.termMonth} AND ${table.dueOn} < ${table.termMonth} + 31
    AND extract(month from ${table.dueOn}) = extract(month from ${table.termMonth})`),
  check("recurring_bill_settlements_shape", sql`
    (${table.status} = 'paid' AND ${table.expenseId} IS NOT NULL AND ${table.linked} = (${table.requestKey} IS NULL))
    OR (${table.status} = 'skipped' AND ${table.expenseId} IS NULL AND NOT ${table.linked} AND ${table.requestKey} IS NULL)
  `),
]);
