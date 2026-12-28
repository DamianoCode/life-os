"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { RowLimitError, rowLimitReached } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { expenseResultState, invalidExpenseState, parseExpenseForm, type ExpenseState } from "./expense-input";
import { recordExpense } from "./expenses";
import { revalidateBudget } from "./revalidate";

export async function addExpenseAction(previous: ExpenseState, form: FormData): Promise<ExpenseState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");

  const input = parseExpenseForm(form);
  if (!input.ok) return invalidExpenseState(input, previous.requestKey);

  const result = await recordExpense(session.user.id, input.expense).catch(rowLimitReached);
  if (result instanceof RowLimitError) return { error: result.message, requestKey: previous.requestKey };
  const { state, revalidate } = expenseResultState(result, previous.requestKey, input.month);
  if (revalidate) revalidateBudget();
  return state;
}
