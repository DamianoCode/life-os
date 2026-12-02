"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { categoryCodes, monthSchema, parseAmount, type CategoryCode } from "./plan";
import { BudgetAccessError, BudgetConflictError, saveBudgetPlan } from "./service";

type FormState = { error?: string; notice?: string };
const revisionSchema = z.string().regex(/^(0|[1-9]\d{0,9})$/)
  .transform(Number).pipe(z.number().int().max(2_147_483_646));
const scopeSchema = z.object({
  householdId: z.string().min(1).max(128),
  month: monthSchema,
  revision: revisionSchema,
});

export async function saveBudgetAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");

  const scope = scopeSchema.safeParse({
    householdId: form.get("householdId"),
    month: form.get("month"),
    revision: form.get("revision"),
  });
  if (!scope.success) return { error: "Otwórz ponownie plan wybranego miesiąca." };

  const limits = {} as Record<CategoryCode, bigint>;
  const contributions = new Map<string, bigint>();
  const amountError = { error: "Podaj kwoty od zera z dokładnością do dwóch miejsc po przecinku." };

  for (const category of categoryCodes) {
    const amount = parseAmount(form.get(`limit:${category}`));
    if (amount === null) return amountError;
    limits[category] = amount;
  }
  for (const [field, value] of form) {
    if (!field.startsWith("contribution:")) continue;
    const userId = field.slice("contribution:".length);
    const amount = parseAmount(value);
    if (amount === null || contributions.has(userId)) return amountError;
    contributions.set(userId, amount);
  }

  try {
    await saveBudgetPlan(session.user.id, { ...scope.data, limits, contributions });
  } catch (error) {
    if (error instanceof BudgetAccessError) return { error: "To gospodarstwo jest już niedostępne." };
    if (error instanceof BudgetConflictError) {
      return { error: "Plan lub lista domowników zmieniły się. Odśwież stronę przed ponownym zapisem." };
    }
    throw error;
  }
  revalidatePath("/budzet");
  return { notice: "Zapisano plan miesiąca." };
}
