import { and, asc, eq, gte, sql } from "drizzle-orm";
import { recurringBills, recurringBillSettlements, recurringBillVersions } from "../../../db/bill-schema";
import { asUser, type AppTransaction } from "../../../db/database";
import { expenses } from "../../../db/expense-schema";
import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw } from "../../../lib/warsaw-date";
import { BudgetAccessError } from "../access";
import { readExpenseLabels, recordExpenseAdjustment, type ExpenseResult } from "../expenses";
import type { CategoryCode } from "../plan";
import { dueTerms, openTermIn, versionAt, type Bill, type BillSettlement, type BillVersion } from "./schedule";

const monthKey = (day: string) => day.slice(0, 7);
const firstDay = (month: string) => `${month}-01`;

async function requireMember(tx: AppTransaction, householdId: string) {
  const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
  if (!rows[0]?.member) throw new BudgetAccessError();
}

/** Bills of the household with their whole history, by name. The caller checks membership; without it RLS returns none. */
export async function readBills(tx: AppTransaction, householdId: string, billId?: string): Promise<Bill[]> {
  const bills = await tx.select().from(recurringBills)
    .where(and(eq(recurringBills.householdId, householdId), billId === undefined ? undefined : eq(recurringBills.id, billId)));
  if (bills.length === 0) return [];
  const versions = Map.groupBy(await tx.select().from(recurringBillVersions)
    .where(and(eq(recurringBillVersions.householdId, householdId), billId === undefined ? undefined : eq(recurringBillVersions.billId, billId)))
    .orderBy(asc(recurringBillVersions.fromMonth)), (row) => row.billId);
  const settlements = Map.groupBy(await tx.select({
    billId: recurringBillSettlements.billId, termMonth: recurringBillSettlements.termMonth, dueOn: recurringBillSettlements.dueOn,
    linked: recurringBillSettlements.linked, expenseId: recurringBillSettlements.expenseId,
    settledOn: sql<string>`to_char(${recurringBillSettlements.settledAt} at time zone 'Europe/Warsaw', 'YYYY-MM-DD')`,
    amountMinor: expenses.amountMinor, paidOn: expenses.expenseDate, payerName: expenses.payerName,
  }).from(recurringBillSettlements)
    .leftJoin(expenses, and(eq(expenses.householdId, recurringBillSettlements.householdId), eq(expenses.id, recurringBillSettlements.expenseId)))
    .where(and(eq(recurringBillSettlements.householdId, householdId), billId === undefined ? undefined : eq(recurringBillSettlements.billId, billId)))
    .orderBy(asc(recurringBillSettlements.termMonth)), (row) => row.billId);

  return bills.map((bill): Bill => ({
    id: bill.id, name: bill.name, category: bill.category, payerId: bill.payerUserId, note: bill.note,
    createdOn: bill.createdOn, lastDay: bill.lastDay, revision: bill.revision,
    versions: (versions.get(bill.id) ?? []).map((version): BillVersion => ({
      fromMonth: monthKey(version.fromMonth), firstMonth: monthKey(version.firstMonth), intervalMonths: version.intervalMonths,
      dueDay: version.dueDay, amountMinor: version.amountMinor, variable: version.variable,
    })),
    settlements: (settlements.get(bill.id) ?? []).map((row): BillSettlement => {
      const term = { month: monthKey(row.termMonth), dueOn: row.dueOn, settledOn: row.settledOn };
      return row.expenseId !== null && row.amountMinor !== null && row.paidOn !== null
        ? { ...term, status: "paid", expenseId: row.expenseId, amountMinor: row.amountMinor, paidOn: row.paidOn, payerName: row.payerName, linked: row.linked }
        : { ...term, status: "skipped" };
    }),
  })).sort((left, right) => left.name.localeCompare(right.name, "pl") || left.id.localeCompare(right.id));
}

export function listBills(userId: string, householdId: string): Promise<Bill[]> {
  return asUser(userId, async (tx) => {
    await requireMember(tx, householdId);
    return readBills(tx, householdId);
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/**
 * Bills of a household to remind about: everything overdue, and what is due from today for the next `days` days. Throws
 * `BudgetAccessError` when `userId` is not an active member.
 */
export async function listDueBills(userId: string, householdId: string, days = 7, today = todayInWarsaw()) {
  return dueTerms(await listBills(userId, householdId), today, addDays(today, days));
}

export type LinkableExpense = { id: string; title: string; category: CategoryCode; amountMinor: bigint; expenseDate: string };

/** Purchases from `from` on that can still be attached to a term: not cancelled and not settling another one. Newest first. */
export function listLinkableExpenses(userId: string, householdId: string, from: string, limit = 60): Promise<LinkableExpense[]> {
  return asUser(userId, async (tx) => {
    const rows = await tx.select({
      id: expenses.id, title: expenses.title, category: expenses.category, amountMinor: expenses.amountMinor, expenseDate: expenses.expenseDate,
    }).from(expenses).where(and(
      eq(expenses.householdId, householdId), gte(expenses.expenseDate, from),
      sql`not exists (select 1 from ${recurringBillSettlements} s where s.household_id = ${expenses.householdId} and s.expense_id = ${expenses.id})`,
    )).orderBy(sql`${expenses.expenseDate} desc`, sql`${expenses.id} desc`).limit(limit);
    const labels = await readExpenseLabels(tx, householdId, rows.map(({ id }) => id));
    return rows.filter(({ id }) => labels.get(id)?.cancelled === false);
  }, { accessMode: "read only" });
}

export type BillDetails = { name: string; category: CategoryCode; payerId: string | null; note: string | null; lastDay: string | null };
export type BillSchedule = Omit<BillVersion, "fromMonth">;
export type SaveBillResult = "saved" | "forbidden" | "payer_unavailable" | "conflict" | "term_unavailable" | "too_early";

async function isPayer(tx: AppTransaction, householdId: string, userId: string) {
  const { rows } = await tx.execute(sql`select 1 from public.budget_household_members(${householdId}) where user_id = ${userId}`);
  return rows.length > 0;
}

/** Adds a bill; the same request sent again adds nothing. */
export async function createBill(
  userId: string, householdId: string, requestKey: string, details: BillDetails, schedule: BillSchedule,
): Promise<SaveBillResult> {
  try {
    return await asUser(userId, async (tx) => {
      await requireMember(tx, householdId);
      if (details.payerId !== null && !(await isPayer(tx, householdId, details.payerId))) return "payer_unavailable";
      // Named columns only: Drizzle's insert names every one, and the day a bill was added is not the application's to set.
      const { rows: [bill] } = await tx.execute<{ id: string }>(sql`
        insert into public.recurring_bills (household_id, name, category, payer_user_id, note, last_day, created_by_user_id, request_key)
        values (${householdId}, ${details.name}, ${details.category}, ${details.payerId}, ${details.note}, ${details.lastDay}::date,
          ${userId}, ${requestKey}::uuid)
        on conflict do nothing returning id
      `);
      if (bill) await insertVersion(tx, householdId, bill.id, { ...schedule, fromMonth: schedule.firstMonth });
      return "saved";
    });
  } catch (error) {
    if (error instanceof BudgetAccessError) return "forbidden";
    throw error;
  }
}

const insertVersion = (tx: AppTransaction, householdId: string, billId: string, version: BillVersion) =>
  tx.insert(recurringBillVersions).values({
    householdId, billId, fromMonth: firstDay(version.fromMonth), firstMonth: firstDay(version.firstMonth),
    intervalMonths: version.intervalMonths, dueDay: version.dueDay, amountMinor: version.amountMinor, variable: version.variable,
  });

/** Locks the bill for the rest of the transaction, as the database functions do, and reads it as it is now. */
async function lockBill(tx: AppTransaction, householdId: string, billId: string): Promise<Bill | undefined> {
  await tx.select({ id: recurringBills.id }).from(recurringBills)
    .where(and(eq(recurringBills.householdId, householdId), eq(recurringBills.id, billId))).for("update");
  return (await readBills(tx, householdId, billId))[0];
}

/**
 * `schedule.first` moves the due day and says when the changed terms start; without it the terms stay on their day and
 * `fromMonth` itself is the first changed one.
 */
export type BillChange = {
  fromMonth: string;
  amountMinor: bigint;
  variable: boolean;
  intervalMonths: number;
  first: { month: string; dueDay: number } | null;
};

/**
 * Changes a bill. Its name, category, payer, note and end are the bill's own; the amount and the schedule change from the
 * chosen open term on, in place of anything planned after it. What was paid or skipped stays as it was.
 */
export function updateBill(
  userId: string, householdId: string, billId: string, revision: number, details: BillDetails, change: BillChange | null,
): Promise<SaveBillResult> {
  return asUser(userId, async (tx) => {
    const bill = await lockBill(tx, householdId, billId);
    if (!bill) return "forbidden";
    if (bill.revision !== revision) return "conflict";
    // The usual payer may have left since; only choosing someone new needs a current member.
    if (details.payerId !== null && details.payerId !== bill.payerId && !(await isPayer(tx, householdId, details.payerId))) return "payer_unavailable";
    if (change) {
      if (!openTermIn(bill, change.fromMonth)) return "term_unavailable";
      const current = versionAt(bill, change.fromMonth);
      const next: BillVersion = {
        fromMonth: change.fromMonth, firstMonth: change.first?.month ?? change.fromMonth, dueDay: change.first?.dueDay ?? current.dueDay,
        intervalMonths: change.intervalMonths, amountMinor: change.amountMinor, variable: change.variable,
      };
      if (next.firstMonth < next.fromMonth) return "too_early";
      const same = next.firstMonth === next.fromMonth && next.dueDay === current.dueDay && next.intervalMonths === current.intervalMonths
        && next.amountMinor === current.amountMinor && next.variable === current.variable;
      if (!same) {
        await tx.delete(recurringBillVersions).where(and(
          eq(recurringBillVersions.householdId, householdId), eq(recurringBillVersions.billId, billId),
          gte(recurringBillVersions.fromMonth, firstDay(change.fromMonth)),
        ));
        await insertVersion(tx, householdId, billId, next);
      }
    }
    await saveDetails(tx, householdId, bill, details);
    return "saved";
  });
}

const saveDetails = (tx: AppTransaction, householdId: string, bill: Bill, { name, category, payerId, note, lastDay }: BillDetails) =>
  tx.update(recurringBills).set({ name, category, payerUserId: payerId, note, lastDay, revision: bill.revision + 1 })
    .where(and(eq(recurringBills.householdId, householdId), eq(recurringBills.id, bill.id)));

/** Ends a bill after `lastDay` or, with `null`, takes the end back. Terms up to that day stay to be paid. */
export function endBill(userId: string, householdId: string, billId: string, revision: number, lastDay: string | null): Promise<SaveBillResult> {
  return asUser(userId, async (tx) => {
    const bill = await lockBill(tx, householdId, billId);
    if (!bill) return "forbidden";
    if (bill.revision !== revision) return "conflict";
    await saveDetails(tx, householdId, bill, { ...bill, lastDay });
    return "saved";
  });
}

type TermCommand = { householdId: string; billId: string; month: string };
export type PaymentSource = { source: "private"; payerId: string } | { source: "pool" } | { source: "goal"; goalId: string };
export type SettleTerm =
  /** One tap: the bill's own amount and usual payer, today. `expectedMinor` is the amount the person saw. */
  | { kind: "pay-usual"; requestKey: string; expectedMinor: bigint }
  | ({ kind: "pay"; requestKey: string; amountMinor: bigint; expenseDate: string } & PaymentSource)
  | { kind: "link"; expenseId: string }
  | { kind: "skip" }
  /** Takes back a skip or an attached purchase. */
  | { kind: "reopen" };
export type SettleResult = ExpenseResult | "not_found" | "already_settled" | "stale_request" | "term_unavailable"
  | "amount_changed" | "expense_unavailable";
export type SettledTerm = { bill: Bill; settlement: BillSettlement | null };

/**
 * Pays, attaches, skips or reopens one term. The bill is locked, so the term is checked against the schedule as it is
 * now, and the database makes the purchase and its settlement together (`pay_recurring_bill_term`).
 */
export function settleTerm(
  userId: string, { householdId, billId, month, ...command }: TermCommand & SettleTerm, today = todayInWarsaw(),
): Promise<{ result: SettleResult; term: SettledTerm | null }> {
  return asUser(userId, async (tx) => {
    const bill = await lockBill(tx, householdId, billId);
    if (!bill) return { result: "forbidden" as const, term: null };
    const settlementIn = (source: Bill) => source.settlements.find((item) => item.month === month) ?? null;
    const settled = settlementIn(bill);
    const dueOn = settled?.dueOn ?? openTermIn(bill, month)?.dueOn;
    const run = async (call: ReturnType<typeof sql>) => {
      const { rows } = await tx.execute<{ result: SettleResult }>(sql`select ${call} as result`);
      if (!rows[0]?.result) throw new Error("Missing bill command result");
      return rows[0].result;
    };
    const term = sql`${householdId}, ${billId}::uuid, ${firstDay(month)}::date`;

    let result: SettleResult;
    if (command.kind === "reopen") {
      result = await run(sql`public.reopen_recurring_bill_term(${term})`);
    } else if (!dueOn) {
      result = "term_unavailable";
    } else if (command.kind === "link" || command.kind === "skip") {
      result = await run(sql`public.settle_recurring_bill_term(
        ${term}, ${dueOn}::date, ${command.kind === "link" ? command.expenseId : null}::uuid)`);
    } else {
      const version = versionAt(bill, month);
      const usual = command.kind === "pay-usual";
      // A repeated request is answered by the database even when the bill has changed since.
      if (usual && !settled && (version.variable || version.amountMinor !== command.expectedMinor)) return { result: "amount_changed", term: null };
      const payment = usual
        ? { amountMinor: command.expectedMinor, expenseDate: settled?.status === "paid" ? settled.paidOn : today,
          source: bill.payerId === null ? "pool" : "private", payerId: bill.payerId, goalId: null }
        : { payerId: null, goalId: null, ...command };
      result = await run(sql`public.pay_recurring_bill_term(
        ${term}, ${dueOn}::date, ${command.requestKey}::uuid, ${payment.amountMinor}::bigint, ${payment.expenseDate}::date,
        ${payment.source}, ${payment.payerId}, ${payment.goalId}::uuid)`);
    }
    const [after] = await readBills(tx, householdId, billId);
    return { result, term: { bill: after, settlement: settlementIn(after) } };
  });
}

/**
 * "Cofnij" right after paying: cancels the term's purchase as a mistake, which puts the term back (a database trigger).
 * The expense must be the one the person saw, so an old page never cancels a later payment.
 */
export function undoPayment(userId: string, householdId: string, expenseId: string, requestKey: string) {
  return recordExpenseAdjustment(userId, { householdId, expenseId, requestKey, kind: "cancellation", reason: "Cofnięto zapłatę stałej opłaty" });
}
