"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { recordExpense } from "./expenses";
import { categoryCodes, expenseTitleMaxLength, householdDay, monthSchema, parseAmount } from "./plan";
import { revalidateBudget } from "./revalidate";

type ExpenseField = "title" | "category" | "expenseDate" | "source" | "payerId" | "goalId" | "amount";
type ExpenseErrors = Partial<Record<ExpenseField, string>>;
/** `month` is the month a saved expense went to; it may differ from the screen when a receipt set the date. */
type ExpenseState = { error?: string; notice?: string; requestKey: string; fieldErrors?: ExpenseErrors; conflict?: boolean; month?: string };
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

export async function addExpenseAction(previous: ExpenseState, form: FormData): Promise<ExpenseState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const failure = (error: string) => ({ error, requestKey: previous.requestKey });
  const invalidFields = (fieldErrors: ExpenseErrors) => ({ fieldErrors, requestKey: previous.requestKey });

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
      if (!Object.hasOwn(invalidFieldMessages, field)) {
        return failure("Otwórz ponownie formularz wybranego miesiąca.");
      }
      fieldErrors[field] = invalidFieldMessages[field];
    }
    return invalidFields(fieldErrors);
  }

  const { month, ...expense } = input.data;
  if (expense.expenseDate.slice(0, 7) !== month || expense.expenseDate > householdDay()) {
    return invalidFields({ expenseDate: "Wybierz dzień zakupu z wybranego miesiąca, najpóźniej dzisiaj." });
  }
  const amountMinor = parseAmount(form.get("amount"));
  if (amountMinor === null || amountMinor === 0n) {
    return invalidFields({ amount: "Podaj kwotę większą od zera, np. 12,50." });
  }

  const result = await recordExpense(session.user.id, { ...expense, amountMinor });
  switch (result) {
    case "saved":
      revalidateBudget();
      return { notice: "Zapisano wydatek.", requestKey: randomUUID(), month };
    case "conflict":
      revalidateBudget();
      return { conflict: true, requestKey: randomUUID() };
    case "forbidden":
      return failure("To gospodarstwo jest już niedostępne.");
    case "payer_unavailable":
      revalidateBudget();
      return invalidFields({ payerId: "Płatnik nie jest już domownikiem. Wybierz aktualnego płatnika." });
    case "insufficient_pool_balance":
      revalidateBudget();
      return failure("W puli brakuje środków dostępnych na ten zakup. Sprawdź saldo, wpłaty lub źródło płatności.");
    case "insufficient_goal_reservation":
      revalidateBudget();
      return invalidFields({ goalId: "Na wybrany cel zarezerwowano mniej niż kwota zakupu." });
    case "goal_not_found":
      revalidateBudget();
      return invalidFields({ goalId: "Ten cel jest już niedostępny. Wybierz inny cel lub źródło płatności." });
    case "invalid":
      return failure("Sprawdź kwotę, opis i datę wydatku.");
  }
}
