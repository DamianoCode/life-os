"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { expenseResultState, invalidExpenseState, parseExpenseForm, type ExpenseState } from "../budget/expense-input";
import { revalidateBudget } from "../budget/revalidate";
import { KitchenAccessError } from "./access";
import { itemsAccusative, parseSettlementItems, settlementConflictMessage, settlementTooManyMessage } from "./settlement";
import { settleShoppingExpense } from "./shopping-settlement";

/**
 * "Zapisz wydatek" on the shopping list: the "Dodaj wydatek" fields plus the ticked bought items (`item`).
 * Same answers as `addExpenseAction`, and a clear error when the list changed in the meantime.
 */
export async function settleShoppingExpenseAction(previous: ExpenseState, form: FormData): Promise<ExpenseState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");

  const input = parseExpenseForm(form);
  if (!input.ok) return invalidExpenseState(input, previous.requestKey);
  const items = parseSettlementItems(form);
  if (!items.success) {
    const error = items.tooMany ? settlementTooManyMessage : "Otwórz ponownie listę zakupów i zaznacz pozycje.";
    return { error, requestKey: previous.requestKey };
  }
  if (items.data.length === 0) return { error: "Zaznacz co najmniej jedną kupioną pozycję.", requestKey: previous.requestKey };

  try {
    const outcome = await settleShoppingExpense(session.user.id, input.expense, items.data);
    revalidatePath("/zakupy");
    revalidatePath("/");
    switch (outcome.status) {
      case "saved": {
        revalidateBudget();
        const notice = outcome.replayed
          ? "Ten wydatek był już zapisany."
          : `Zapisano wydatek i rozliczono ${itemsAccusative(outcome.settledCount)}.`;
        return expenseResultState("saved", previous.requestKey, input.month, notice).state;
      }
      case "items_changed":
        return { error: settlementConflictMessage(outcome), requestKey: previous.requestKey };
      case "expense": {
        const { state, revalidate } = expenseResultState(outcome.result, previous.requestKey, input.month);
        if (revalidate) revalidateBudget();
        return state;
      }
    }
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: "To gospodarstwo jest już niedostępne.", requestKey: previous.requestKey };
    throw error;
  }
}
