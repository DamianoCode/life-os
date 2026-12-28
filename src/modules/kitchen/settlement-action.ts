"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { expenseResultState, invalidExpenseState, parseExpenseForm, type ExpenseState } from "../budget/expense-input";
import { revalidateBudget } from "../budget/revalidate";
import { KitchenAccessError } from "./access";
import {
  itemsAccusative, parseReceiptQuantities, parseReceiptSelection, parseSettlementItems, settlementConflictMessage, settlementMaxItems, settlementTooManyMessage,
} from "./settlement";
import { parseReceiptPrices } from "./prices/input";
import { settleShoppingExpense } from "./shopping-settlement";

/**
 * "Zapisz wydatek" on the shopping list: the "Dodaj wydatek" fields plus the ticked bought items (`item`), and from the
 * "Z paragonu" sheet also items to buy to tick off (`buy`) and receipt lines to add (`add`, `parseReceiptSelection`) and the
 * receipt's prices (`parseReceiptPrices`).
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
  const receipt = parseReceiptSelection(form);
  if (!receipt.success) {
    const error = receipt.tooMany ? settlementTooManyMessage
      : receipt.emptyName ? "Wpisz nazwę każdej zaznaczonej pozycji spoza listy."
      : "Otwórz ponownie listę zakupów i zaznacz pozycje.";
    return { error, requestKey: previous.requestKey };
  }
  const quantities = parseReceiptQuantities(form, [...items.data.map(({ id }) => id), ...receipt.toBuy.map(({ id }) => id)]);
  if (!quantities.success) {
    return { error: "Ilość z paragonu jest nieprawidłowa. Odczytaj paragon jeszcze raz.", requestKey: previous.requestKey };
  }
  const prices = parseReceiptPrices(form);
  if (!prices.success) {
    return { error: "Ceny z paragonu są nieprawidłowe. Odczytaj paragon jeszcze raz.", requestKey: previous.requestKey };
  }
  const total = items.data.length + receipt.toBuy.length + receipt.added.length;
  if (total === 0) return { error: "Zaznacz co najmniej jedną pozycję.", requestKey: previous.requestKey };
  if (total > settlementMaxItems) return { error: settlementTooManyMessage, requestKey: previous.requestKey };

  try {
    const outcome = await settleShoppingExpense(session.user.id, input.expense, items.data, {
      toBuy: receipt.toBuy, added: receipt.added, bought: quantities.bought, prices: prices.prices,
    });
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
    if (error instanceof RowLimitError) return { error: error.message, requestKey: previous.requestKey };
    throw error;
  }
}
