import { sql } from "drizzle-orm";
import {
  bigint, check, date, foreignKey, index, integer, numeric, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth-schema";
import { budgetCategory } from "./budget-schema";

export const expenses = pgTable("expenses", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  category: budgetCategory("category").notNull(),
  title: text("title").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  expenseDate: date("expense_date").notNull(),
  payerName: text("payer_name"),
}, (table) => [
  unique("expenses_household_id_unique").on(table.householdId, table.id),
  index("expenses_household_date_idx").on(table.householdId, table.expenseDate),
  check("expenses_amount_positive", sql`${table.amountMinor} > 0`),
  check("expenses_title_length", sql`char_length(btrim(${table.title})) BETWEEN 1 AND 160`),
]);

export const ledgerAccountKind = pgEnum("ledger_account_kind", ["expense", "member_funding", "shared_cash"]);

export const ledgerAccounts = pgTable("ledger_accounts", {
  householdId: text("household_id").notNull().references(() => organization.id),
  accountKey: text("account_key").notNull(),
  kind: ledgerAccountKind("kind").notNull(),
  participantUserId: text("participant_user_id"),
  balanceMinor: numeric("balance_minor"),
  // Part of the shared cash balance held for savings goals; ordinary pool purchases cannot spend it.
  reservedMinor: numeric("reserved_minor"),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.accountKey] }),
  check("ledger_account_identity", sql`
    (${table.kind} = 'expense' AND ${table.participantUserId} IS NULL AND ${table.accountKey} = 'expense')
    OR (${table.kind} = 'member_funding' AND ${table.participantUserId} IS NOT NULL
      AND ${table.accountKey} = 'member:' || ${table.participantUserId})
    OR (${table.kind}::text = 'shared_cash' AND ${table.participantUserId} IS NULL AND ${table.accountKey} = 'shared_cash')
  `),
  check("ledger_account_balance", sql`
    (${table.kind}::text = 'shared_cash' AND ${table.balanceMinor} IS NOT NULL AND ${table.reservedMinor} IS NOT NULL
      AND ${table.reservedMinor} >= 0 AND ${table.balanceMinor} >= ${table.reservedMinor})
    OR (${table.kind}::text <> 'shared_cash' AND ${table.balanceMinor} IS NULL AND ${table.reservedMinor} IS NULL)
  `),
]);

export const journalEntryKind = pgEnum("journal_entry_kind", ["purchase", "contribution", "refund", "cancellation"]);

export const journalEntries = pgTable("journal_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  householdId: text("household_id").notNull().references(() => organization.id),
  expenseId: uuid("expense_id"),
  kind: journalEntryKind("kind").notNull(),
  contributionDate: date("contribution_date"),
  adjustmentDate: date("adjustment_date"),
  cancellationReason: text("cancellation_reason"),
  actorUserId: text("actor_user_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("journal_entries_household_id_unique").on(table.householdId, table.id),
  unique("journal_entries_request_unique").on(table.householdId, table.actorUserId, table.kind, table.requestKey),
  uniqueIndex("journal_entries_purchase_unique").on(table.householdId, table.expenseId)
    .where(sql`${table.kind} = 'purchase'`),
  index("journal_entries_contribution_date_idx").on(table.householdId, table.contributionDate)
    .where(sql`${table.contributionDate} IS NOT NULL`),
  index("journal_entries_adjustment_date_idx").on(table.householdId, table.adjustmentDate)
    .where(sql`${table.adjustmentDate} IS NOT NULL`),
  index("journal_entries_expense_adjustment_idx").on(table.householdId, table.expenseId)
    .where(sql`${table.adjustmentDate} IS NOT NULL`),
  uniqueIndex("journal_entries_cancellation_unique").on(table.householdId, table.expenseId)
    .where(sql`${table.cancellationReason} IS NOT NULL`),
  check("journal_entry_subject", sql`
    (${table.kind} = 'purchase' AND ${table.expenseId} IS NOT NULL AND ${table.contributionDate} IS NULL
      AND ${table.adjustmentDate} IS NULL AND ${table.cancellationReason} IS NULL)
    OR (${table.kind}::text = 'contribution' AND ${table.expenseId} IS NULL AND ${table.contributionDate} IS NOT NULL
      AND ${table.adjustmentDate} IS NULL AND ${table.cancellationReason} IS NULL)
    OR (${table.kind}::text = 'refund' AND ${table.expenseId} IS NOT NULL AND ${table.contributionDate} IS NULL
      AND ${table.adjustmentDate} IS NOT NULL AND ${table.cancellationReason} IS NULL)
    OR (${table.kind}::text = 'cancellation' AND ${table.expenseId} IS NOT NULL AND ${table.contributionDate} IS NULL
      AND ${table.adjustmentDate} IS NOT NULL AND ${table.cancellationReason} IS NOT NULL
      AND char_length(${table.cancellationReason}) BETWEEN 1 AND 160 AND ${table.cancellationReason} ~ '[^[:space:]]')
  `),
  foreignKey({
    name: "journal_entries_expense_fk",
    columns: [table.householdId, table.expenseId],
    foreignColumns: [expenses.householdId, expenses.id],
  }),
]);

export const journalLines = pgTable("journal_lines", {
  householdId: text("household_id").notNull(),
  entryId: uuid("entry_id").notNull(),
  lineNumber: integer("line_number").notNull(),
  accountKey: text("account_key").notNull(),
  debitMinor: bigint("debit_minor", { mode: "bigint" }).notNull(),
  creditMinor: bigint("credit_minor", { mode: "bigint" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.entryId, table.lineNumber] }),
  foreignKey({
    name: "journal_lines_entry_fk",
    columns: [table.householdId, table.entryId],
    foreignColumns: [journalEntries.householdId, journalEntries.id],
  }),
  foreignKey({
    name: "journal_lines_account_fk",
    columns: [table.householdId, table.accountKey],
    foreignColumns: [ledgerAccounts.householdId, ledgerAccounts.accountKey],
  }),
  check("journal_line_one_side", sql`
    (${table.debitMinor} > 0 AND ${table.creditMinor} = 0)
    OR (${table.creditMinor} > 0 AND ${table.debitMinor} = 0)
  `),
]);
