import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ExpenseCommand, ExpenseResult } from "./expenses";
import { categoryCodes, expenseTitleMaxLength, householdDay, monthSchema, parseAmount } from "./plan";

type ExpenseField = "title" | "category" | "expenseDate" | "source" | "payerId" | "goalId" | "amount";
export type ExpenseErrors = Partial<Record<ExpenseField, string>>;
/** `month` is the month a saved expense went to; it may differ from the screen when a receipt set the date. */
export type ExpenseState = {
  error?: string;
  notice?: string;
  requestKey: string;
  fieldErrors?: ExpenseErrors;
  conflict?: boolean;
  month?: string;
};

const invalidFieldMessages = {
  title: `Wpisz opis zakupu, maksymalnie ${expenseTitleMaxLength} znaków.`,
  category: "Wybierz kategorię zakupu.",
  expenseDate: "Wpisz prawidłową datę zakupu.",
  source: "Wybierz źródło płatności.",
  payerId: "Wybierz, kto zapłacił za zakup.",
  goalId: "Wybierz cel oszczędzania.",
} as const;
const commonExpenseFields = z.object({
  householdId: z.string().min(1).max(128),
  month: monthSchema,
  requestKey: z.uuid(),
  title: z.string().trim().min(1).max(expenseTitleMaxLength),
  category: z.enum(categoryCodes),
  expenseDate: z.iso.date(),
});
const expenseSchema = z.discriminatedUnion("source", [
  commonExpenseFields.extend({ source: z.literal("private"), payerId: z.string().min(1).max(128) }),
  commonExpenseFields.extend({ source: z.literal("pool") }),
  commonExpenseFields.extend({ source: z.literal("goal"), goalId: z.uuid() }),
]);

export type ParsedExpense =
  | { ok: true; month: string; expense: ExpenseCommand }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: ExpenseErrors };

/** The "Dodaj wydatek" form, checked as `addExpenseAction` always did: fields, then date in month, then amount. */
export function parseExpenseForm(form: FormData, today = householdDay()): ParsedExpense {
  const input = expenseSchema.safeParse({
    householdId: form.get("householdId"),
    month: form.get("month"),
    requestKey: form.get("requestKey"),
    title: form.get("title"),
    category: form.get("category"),
    expenseDate: form.get("expenseDate"),
    source: form.get("source") ?? "private",
    payerId: form.get("payerId"),
    goalId: form.get("goalId"),
  });
  if (!input.success) {
    const fieldErrors: ExpenseErrors = {};
    for (const issue of input.error.issues) {
      const field = issue.path[0] as keyof typeof invalidFieldMessages;
      if (!Object.hasOwn(invalidFieldMessages, field)) return { ok: false, error: "Otwórz ponownie formularz wybranego miesiąca." };
      fieldErrors[field] = invalidFieldMessages[field];
    }
    return { ok: false, fieldErrors };
  }

  const { month, ...expense } = input.data;
  if (expense.expenseDate.slice(0, 7) !== month || expense.expenseDate > today) {
    return { ok: false, fieldErrors: { expenseDate: "Wybierz dzień zakupu z wybranego miesiąca, najpóźniej dzisiaj." } };
  }
  const amountMinor = parseAmount(form.get("amount"));
  if (amountMinor === null || amountMinor === 0n) {
    return { ok: false, fieldErrors: { amount: "Podaj kwotę większą od zera, np. 12,50." } };
  }
  return { ok: true, month, expense: { ...expense, amountMinor } };
}

/** The form's answer to input it could not take; the key stays, because nothing was saved. */
export function invalidExpenseState(input: Extract<ParsedExpense, { ok: false }>, requestKey: string): ExpenseState {
  return "error" in input ? { error: input.error, requestKey } : { fieldErrors: input.fieldErrors, requestKey };
}

/**
 * What the form shows for a result of `record_household_expense`, and whether the budget changed underneath
 * (so the caller revalidates it). A saved expense gets a fresh key: the next one is a new purchase.
 */
export function expenseResultState(result: ExpenseResult, requestKey: string, month: string, notice = "Zapisano wydatek."): {
  state: ExpenseState;
  revalidate: boolean;
} {
  switch (result) {
    case "saved":
      return { state: { notice, requestKey: randomUUID(), month }, revalidate: true };
    case "conflict":
      return { state: { conflict: true, requestKey: randomUUID() }, revalidate: true };
    case "forbidden":
      return { state: { error: "To gospodarstwo jest już niedostępne.", requestKey }, revalidate: false };
    case "payer_unavailable":
      return { state: { fieldErrors: { payerId: "Płatnik nie jest już domownikiem. Wybierz aktualnego płatnika." }, requestKey }, revalidate: true };
    case "insufficient_pool_balance":
      return {
        state: { error: "W puli brakuje środków dostępnych na ten zakup. Sprawdź saldo, wpłaty lub źródło płatności.", requestKey },
        revalidate: true,
      };
    case "insufficient_goal_reservation":
      return { state: { fieldErrors: { goalId: "Na wybrany cel zarezerwowano mniej niż kwota zakupu." }, requestKey }, revalidate: true };
    case "goal_not_found":
      return {
        state: { fieldErrors: { goalId: "Ten cel jest już niedostępny. Wybierz inny cel lub źródło płatności." }, requestKey },
        revalidate: true,
      };
    case "invalid":
      return { state: { error: "Sprawdź kwotę, opis i datę wydatku.", requestKey }, revalidate: false };
  }
}
