import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { expenses } from "../../db/expense-schema";
import type { CategoryCode } from "./plan";

type ExpenseCommand = {
  householdId: string;
  requestKey: string;
  title: string;
  category: CategoryCode;
  amountMinor: bigint;
  expenseDate: string;
} & ({ source?: "private"; payerId: string } | { source: "pool"; payerId?: never });

type ExpenseResult = "saved" | "conflict" | "forbidden" | "payer_unavailable" | "insufficient_pool_balance" | "invalid";

export async function recordExpense(userId: string, expense: ExpenseCommand) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ result: ExpenseResult }>(sql`
      select public.record_household_expense(
        ${expense.householdId}, ${expense.requestKey}::uuid, ${expense.title},
        ${expense.category}::public.budget_category, ${expense.amountMinor}::bigint,
        ${expense.expenseDate}::date, ${expense.source ?? "private"}, ${expense.payerId ?? null}
      ) as result
    `);
    const result = rows[0]?.result;
    if (!result) throw new Error("Missing expense command result");
    return result;
  });
}

export function listMonthExpenses(tx: AppTransaction, householdId: string, month: string) {
  const start = `${month}-01`;
  return tx.select({
    id: expenses.id,
    category: expenses.category,
    title: expenses.title,
    amountMinor: expenses.amountMinor,
    expenseDate: expenses.expenseDate,
    payerName: expenses.payerName,
  }).from(expenses).where(and(
    eq(expenses.householdId, householdId),
    gte(expenses.expenseDate, start),
    lt(expenses.expenseDate, sql`(${start}::date + interval '1 month')::date`),
  )).orderBy(desc(expenses.expenseDate), desc(expenses.id));
}

export type ExpenseRow = Awaited<ReturnType<typeof listMonthExpenses>>[number];
