"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError, rowLimitReached } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { recordExpenseAdjustment } from "./expenses";
import { householdDay, parseAmount } from "./plan";
import { revalidateBudget } from "./revalidate";

type AdjustmentField = "amount" | "date" | "reason";
type AdjustmentErrors = Partial<Record<AdjustmentField, string>>;
type AdjustmentState = {
  requestKey: string;
  error?: string;
  notice?: string;
  fieldErrors?: AdjustmentErrors;
  conflict?: boolean;
};

const adjustmentScope = z.object({
  householdId: z.string().min(1).max(128),
  expenseId: z.uuid(),
  requestKey: z.uuid(),
  kind: z.enum(["refund", "cancellation"]),
});
const refundDateSchema = z.iso.date();
const cancellationReasonSchema = z.string().trim().min(1).max(160);
const dateError = "Wybierz dzień zwrotu od daty zakupu do dzisiaj.";

export async function adjustExpenseAction(previous: AdjustmentState, form: FormData): Promise<AdjustmentState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const failure = (error: string) => ({ error, requestKey: previous.requestKey });
  const invalidFields = (fieldErrors: AdjustmentErrors) => ({ fieldErrors, requestKey: previous.requestKey });
  const scope = adjustmentScope.safeParse({
    householdId: form.get("householdId"),
    expenseId: form.get("expenseId"),
    requestKey: form.get("requestKey"),
    kind: form.get("kind"),
  });
  if (!scope.success) return failure("Otwórz ponownie formularz zakupu.");

  const { kind, ...purchase } = scope.data;
  let result: Awaited<ReturnType<typeof recordExpenseAdjustment>> | RowLimitError;
  if (kind === "refund") {
    const amountMinor = parseAmount(form.get("amount"));
    const date = refundDateSchema.safeParse(form.get("date"));
    const validDate = date.success && date.data <= householdDay();
    const validAmount = amountMinor !== null && amountMinor > 0n;
    if (!validAmount || !validDate) {
      return invalidFields({
        ...(!validAmount && { amount: "Podaj kwotę zwrotu większą od zera, np. 12,50." }),
        ...(!validDate && { date: dateError }),
      });
    }
    result = await recordExpenseAdjustment(session.user.id, { ...purchase, kind, amountMinor, date: date.data }).catch(rowLimitReached);
  } else {
    const reason = cancellationReasonSchema.safeParse(form.get("reason"));
    if (!reason.success) return invalidFields({ reason: "Wpisz powód anulowania, maksymalnie 160 znaków." });
    result = await recordExpenseAdjustment(session.user.id, { ...purchase, kind, reason: reason.data }).catch(rowLimitReached);
  }
  if (result instanceof RowLimitError) return failure(result.message);

  switch (result) {
    case "saved":
      revalidateBudget();
      return {
        notice: kind === "refund" ? "Zapisano zwrot." : "Anulowano błędny wpis.",
        requestKey: randomUUID(),
      };
    case "conflict":
      revalidateBudget();
      return { conflict: true, requestKey: randomUUID() };
    case "forbidden":
    case "not_found":
      revalidateBudget();
      return failure("Ten zakup jest już niedostępny.");
    case "invalid_date":
      return invalidFields({ date: dateError });
    case "already_cancelled":
      revalidateBudget();
      return failure("Ten zakup został już anulowany.");
    case "has_refunds":
      revalidateBudget();
      return failure("Zakup ma już zapisany zwrot. Anulowanie jest niedostępne.");
    case "refund_limit":
      revalidateBudget();
      return invalidFields({ amount: "Kwota przekracza kwotę pozostałą do zwrotu za ten zakup." });
    case "invalid":
      return failure("Sprawdź dane i spróbuj ponownie.");
  }
}
