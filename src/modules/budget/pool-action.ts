"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError, rowLimitReached } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { householdDay, monthSchema, parseAmount } from "./plan";
import { recordPoolContribution } from "./pool";
import { revalidateBudget } from "./revalidate";

type ContributionField = "amount" | "contributionDate" | "contributorId";
type ContributionErrors = Partial<Record<ContributionField, string>>;
type ContributionState = {
  requestKey: string;
  notice?: string;
  error?: string;
  fieldErrors?: ContributionErrors;
  conflict?: boolean;
};

const contributionScope = z.object({
  householdId: z.string().min(1).max(128),
  month: monthSchema,
  requestKey: z.uuid(),
});
const contributorSchema = z.string().min(1).max(128);
const contributionDateSchema = z.iso.date();

export async function addPoolContributionAction(previous: ContributionState, form: FormData): Promise<ContributionState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const failure = (error: string) => ({ error, requestKey: previous.requestKey });
  const invalidFields = (fieldErrors: ContributionErrors) => ({ fieldErrors, requestKey: previous.requestKey });
  const scope = contributionScope.safeParse({
    householdId: form.get("householdId"),
    month: form.get("month"),
    requestKey: form.get("requestKey"),
  });
  if (!scope.success) return failure("Otwórz ponownie formularz wybranego miesiąca.");

  const { householdId, month, requestKey } = scope.data;
  const amountMinor = parseAmount(form.get("amount"));
  const contributionDate = contributionDateSchema.safeParse(form.get("contributionDate"));
  const contributorId = contributorSchema.safeParse(form.get("contributorId"));
  const fieldErrors: ContributionErrors = {};
  if (amountMinor === null || amountMinor === 0n) fieldErrors.amount = "Podaj kwotę większą od zera, np. 12,50.";
  if (!contributionDate.success || !contributionDate.data.startsWith(month) || contributionDate.data > householdDay()) {
    fieldErrors.contributionDate = "Wybierz dzień wpłaty z wybranego miesiąca, najpóźniej dzisiaj.";
  }
  if (!contributorId.success) fieldErrors.contributorId = "Wybierz, kto wpłacił pieniądze.";
  if (amountMinor === null || !contributionDate.success || !contributorId.success || Object.keys(fieldErrors).length) {
    return invalidFields(fieldErrors);
  }

  const result = await recordPoolContribution(session.user.id, {
    householdId, requestKey, amountMinor, contributionDate: contributionDate.data, contributorId: contributorId.data,
  }).catch(rowLimitReached);
  if (result instanceof RowLimitError) return failure(result.message);
  switch (result) {
    case "saved":
      revalidateBudget();
      return { notice: "Zapisano wpłatę do puli.", requestKey: randomUUID() };
    case "conflict":
      revalidateBudget();
      return { conflict: true, requestKey: randomUUID() };
    case "forbidden":
      return failure("To gospodarstwo jest już niedostępne.");
    case "contributor_unavailable":
      revalidateBudget();
      return invalidFields({ contributorId: "Ta osoba nie jest już domownikiem. Wybierz aktualnego domownika." });
    case "invalid":
      return failure("Sprawdź kwotę i datę wpłaty.");
  }
}
