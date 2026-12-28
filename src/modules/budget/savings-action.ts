"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError, rowLimitReached } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { monthSchema, parseAmount } from "./plan";
import { revalidateBudget } from "./revalidate";
import { saveSavingsGoal, type SavingsCommand } from "./savings";

type Field = "title" | "amount";
export type SavingsState = {
  requestKey: string;
  notice?: string;
  error?: string;
  fieldErrors?: Partial<Record<Field, string>>;
  conflict?: boolean;
};

const scopeSchema = z.object({
  householdId: z.string().min(1).max(128),
  requestKey: z.uuid(),
});
const commandSchema = z.discriminatedUnion("kind", [
  scopeSchema.extend({ kind: z.literal("create"), title: z.string().trim().min(1).max(160) }),
  scopeSchema.extend({ kind: z.literal("plan"), goalId: z.uuid(), month: monthSchema, expectedMinor: z.string().regex(/^\d{1,14}$/) }),
  scopeSchema.extend({ kind: z.enum(["reserve", "release"]), goalId: z.uuid() }),
]);

const notices = {
  create: "Dodano cel oszczędzania.",
  plan: "Zapisano plan odkładania.",
  reserve: "Zarezerwowano środki na cel.",
  release: "Środki wróciły do dostępnej puli.",
};

export async function saveSavingsAction(previous: SavingsState, form: FormData): Promise<SavingsState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const failure = (error: string) => ({ error, requestKey: previous.requestKey });
  const fieldError = (field: Field, error: string) => ({ fieldErrors: { [field]: error }, requestKey: previous.requestKey });
  const parsed = commandSchema.safeParse({
    householdId: form.get("householdId"),
    requestKey: previous.requestKey,
    kind: form.get("kind"),
    title: form.get("title"),
    goalId: form.get("goalId"),
    month: form.get("month"),
    expectedMinor: form.get("expectedMinor"),
  });
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path[0] === "title")) {
      return fieldError("title", "Wpisz nazwę celu, maksymalnie 160 znaków.");
    }
    return failure("Odśwież budżet i otwórz formularz celu ponownie.");
  }
  const input = parsed.data;
  const amountMinor = parseAmount(form.get("amount"));
  if (amountMinor === null || (input.kind !== "plan" && amountMinor === 0n)) {
    return fieldError("amount", input.kind === "plan" ? "Podaj kwotę od zera, np. 12,50." : "Podaj kwotę większą od zera, np. 12,50.");
  }
  let command: SavingsCommand;
  if (input.kind === "create") {
    command = { ...input, targetMinor: amountMinor };
  } else if (input.kind === "plan") {
    command = { ...input, amountMinor, expectedMinor: BigInt(input.expectedMinor) };
  } else {
    command = { ...input, amountMinor };
  }

  const result = await saveSavingsGoal(session.user.id, command).catch(rowLimitReached);
  if (result instanceof RowLimitError) return failure(result.message);
  switch (result) {
    case "saved":
      revalidateBudget();
      return { notice: notices[input.kind], requestKey: randomUUID() };
    case "conflict":
      revalidateBudget();
      return {
        conflict: input.kind === "plan",
        error: input.kind === "plan"
          ? "Plan tego celu zmienił się. Sprawdź aktualną kwotę przed ponownym zapisem."
          : "To zgłoszenie zostało już zapisane. Sprawdź stan celu przed kolejną operacją.",
        requestKey: randomUUID(),
      };
    case "forbidden":
      return failure("To gospodarstwo jest już niedostępne.");
    case "not_found":
      return failure("Ten cel jest już niedostępny.");
    case "insufficient_available":
      revalidateBudget();
      return fieldError("amount", "Dostępna kwota w puli jest mniejsza. Wpisz niższą kwotę lub dodaj wpłatę.");
    case "insufficient_reserved":
      revalidateBudget();
      return fieldError("amount", "Na ten cel zarezerwowano mniej. Wpisz niższą kwotę.");
    case "invalid":
      return failure("Sprawdź dane celu i spróbuj ponownie.");
  }
}
