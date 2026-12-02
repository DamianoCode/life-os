"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { recordExpense } from "./expenses";
import { categoryCodes, householdDay, monthSchema, parseAmount } from "./plan";

type ExpenseState = { error?: string; notice?: string; requestKey: string };
const expenseSchema = z.object({
  householdId: z.string().min(1).max(128),
  month: monthSchema,
  requestKey: z.uuid(),
  title: z.string().trim().min(1).max(160),
  category: z.enum(categoryCodes),
  expenseDate: z.iso.date(),
  payerId: z.string().min(1).max(128),
});

export async function addExpenseAction(previous: ExpenseState, form: FormData): Promise<ExpenseState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const failure = (error: string) => ({ error, requestKey: previous.requestKey });

  const input = expenseSchema.safeParse({
    householdId: form.get("householdId"),
    month: form.get("month"),
    requestKey: form.get("requestKey"),
    title: form.get("title"),
    category: form.get("category"),
    expenseDate: form.get("expenseDate"),
    payerId: form.get("payerId"),
  });
  if (!input.success) return failure("Podaj opis i sprawdź kategorię, datę oraz płatnika.");

  const { month, ...expense } = input.data;
  if (expense.expenseDate.slice(0, 7) !== month || expense.expenseDate > householdDay()) {
    return failure("Wybierz dzień zakupu z wybranego miesiąca, najpóźniej dzisiaj.");
  }
  const amountMinor = parseAmount(form.get("amount"));
  if (amountMinor === null || amountMinor === 0n) {
    return failure("Podaj kwotę większą od zera, z dokładnością do dwóch miejsc po przecinku.");
  }

  const result = await recordExpense(session.user.id, { ...expense, amountMinor });
  switch (result) {
    case "saved":
      revalidatePath("/budzet");
      return { notice: "Zapisano wydatek.", requestKey: randomUUID() };
    case "conflict":
      return failure("Wydatek z tego formularza już zapisano z innymi danymi. Odśwież stronę przed dodaniem następnego.");
    case "forbidden":
      return failure("To gospodarstwo jest już niedostępne.");
    case "payer_unavailable":
      revalidatePath("/budzet");
      return failure("Płatnik nie jest już domownikiem. Wybierz aktualnego płatnika.");
    case "invalid":
      return failure("Sprawdź kwotę, opis i datę wydatku.");
  }
}
