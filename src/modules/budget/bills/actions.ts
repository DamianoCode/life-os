"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError, rowLimitReached } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { formatAmount, householdDay, monthSchema, parseAmount } from "../plan";
import { revalidateBudget } from "../revalidate";
import { dayText } from "./day-text";
import { parseBillChange, parseNewBill, parsePayment, submittedBill, type BillFieldErrors, type BillFormValues } from "./input";
import { paidTerms } from "./schedule";
import { createBill, endBill, settleTerm, undoPayment, updateBill, type SaveBillResult, type SettleResult, type SettleTerm } from "./service";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

const householdSchema = z.string().min(1).max(128);
const revisionSchema = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number);

/** `attempt` grows with every answer: the fields are drawn anew from `values` then, also after React's own form reset. */
export type BillFormState = {
  requestKey: string;
  attempt: number;
  notice?: string;
  error?: string;
  fieldErrors?: BillFieldErrors;
  values?: BillFormValues;
};

const saveErrors: Record<Exclude<SaveBillResult, "saved" | "payer_unavailable" | "term_unavailable" | "too_early">, string> = {
  forbidden: "Ta opłata jest już niedostępna.",
  conflict: "Ktoś zmienił tę opłatę w międzyczasie. Sprawdź jej aktualne dane i popraw jeszcze raz.",
};
const saveFieldErrors: Partial<Record<SaveBillResult, BillFieldErrors>> = {
  payer_unavailable: { payer: "Ta osoba nie jest już domownikiem. Wybierz kogoś innego." },
  term_unavailable: { fromMonth: "Ten termin jest już zapłacony albo pominięty. Wybierz inny." },
  too_early: { first: "Pierwszy termin po zmianie nie może wypaść przed miesiącem wybranego terminu." },
};

/** Adds a bill or, with `billId`, changes one. */
export async function saveBillAction(previous: BillFormState, form: FormData): Promise<BillFormState> {
  const userId = await currentUserId();
  const attempt = previous.attempt + 1;
  const refused = (state: Pick<BillFormState, "error" | "fieldErrors">) =>
    ({ ...state, attempt, requestKey: previous.requestKey, values: submittedBill(form) });
  const household = householdSchema.safeParse(form.get("householdId"));
  const requestKey = z.uuid().safeParse(form.get("requestKey"));
  if (!household.success || !requestKey.success) return refused({ error: "Odśwież budżet i otwórz formularz ponownie." });

  let result: SaveBillResult;
  const editing = form.has("billId");
  if (editing) {
    const billId = z.uuid().safeParse(form.get("billId"));
    const revision = revisionSchema.safeParse(form.get("revision"));
    if (!billId.success || !revision.success) return refused({ error: "Odśwież budżet i otwórz formularz ponownie." });
    const input = parseBillChange(form);
    if (!input.ok) return refused({ fieldErrors: input.fieldErrors });
    result = await updateBill(userId, household.data, billId.data, revision.data, input.details, input.change);
  } else {
    const input = parseNewBill(form);
    if (!input.ok) return refused({ fieldErrors: input.fieldErrors });
    const created = await createBill(userId, household.data, requestKey.data, input.details, input.schedule).catch(rowLimitReached);
    if (created instanceof RowLimitError) return refused({ error: created.message });
    result = created;
  }

  if (result === "saved") {
    revalidateBudget();
    return { attempt, requestKey: randomUUID(), notice: editing ? "Zapisano zmiany." : "Dodano opłatę." };
  }
  if (result !== "forbidden") revalidateBudget();
  const fieldErrors = saveFieldErrors[result];
  if (fieldErrors) return refused({ fieldErrors });
  const error = saveErrors[result as keyof typeof saveErrors];
  // After a conflict the form shows what is saved now, not the old values over it.
  return result === "conflict" ? { error, attempt, requestKey: previous.requestKey } : refused({ error });
}

/** Ends a bill after the chosen day, or takes the end back when no day is sent. */
export async function endBillAction(previous: BillFormState, form: FormData): Promise<BillFormState> {
  const userId = await currentUserId();
  const state = { attempt: previous.attempt + 1, requestKey: previous.requestKey };
  const resume = form.get("intent") === "resume";
  const input = z.object({ householdId: householdSchema, billId: z.uuid(), revision: revisionSchema }).safeParse(Object.fromEntries(form));
  if (!input.success) return { ...state, error: "Odśwież budżet i spróbuj ponownie." };
  const lastDay = z.iso.date().refine((day) => day >= "2000-01-01" && day <= "2100-12-31").safeParse(form.get("lastDay"));
  if (!resume && !lastDay.success) return { ...state, fieldErrors: { lastDay: "Wpisz prawidłowy dzień." }, values: submittedBill(form) };

  const { householdId, billId, revision } = input.data;
  const result = await endBill(userId, householdId, billId, revision, resume || !lastDay.success ? null : lastDay.data);
  revalidateBudget();
  if (result === "saved") return { ...state, notice: resume ? "Cofnięto zakończenie opłaty." : "Zapisano koniec opłaty." };
  return { ...state, error: saveErrors[result as keyof typeof saveErrors] };
}

/** The answer to the last action in a list of terms; `term` ("<bill>:<month>") says under which row it belongs. */
export type SettleState = {
  attempt: number;
  term?: string;
  notice?: string;
  error?: string;
  fieldErrors?: BillFieldErrors;
  values?: BillFormValues;
  /** The purchase just made: where it can be corrected, and what "Cofnij" cancels. */
  expense?: { id: string; month: string };
};

const settleErrors: Record<Exclude<SettleResult, "saved">, string> = {
  forbidden: "Ta opłata jest już niedostępna.",
  not_found: "Ta opłata jest już niedostępna.",
  term_unavailable: "Tego terminu nie ma już na liście. Ktoś mógł zmienić opłatę.",
  already_settled: "Ten termin jest już zapłacony albo pominięty. Nic nie zapisano drugi raz.",
  stale_request: "Ta zapłata została wcześniej cofnięta. Spróbuj jeszcze raz.",
  conflict: "Ten termin zapisano już z innymi danymi. Sprawdź wydatek w Budżecie.",
  amount_changed: "Kwota tej opłaty zmieniła się. Sprawdź ją i spróbuj jeszcze raz.",
  payer_unavailable: "Osoba, która zwykle płaci, nie jest już domownikiem. Wybierz inne źródło płatności.",
  insufficient_pool_balance: "We wspólnej puli brakuje środków. Dodaj wpłatę albo wybierz inne źródło płatności.",
  insufficient_goal_reservation: "Na ten cel odłożono mniej niż kwota opłaty. Wybierz inne źródło płatności.",
  goal_not_found: "Ten cel jest już niedostępny. Wybierz inne źródło płatności.",
  expense_unavailable: "Tego wydatku nie można już dołączyć. Wybierz inny.",
  invalid: "Sprawdź kwotę i datę, a potem spróbuj jeszcze raz.",
};

const termSchema = z.object({ householdId: householdSchema, billId: z.uuid(), month: monthSchema, requestKey: z.uuid() });

/** Every action on a term: "Zapłacone", another payment, attaching, skipping and taking it back. */
export async function settleBillAction(previous: SettleState, form: FormData): Promise<SettleState> {
  const userId = await currentUserId();
  const attempt = previous.attempt + 1;
  const input = termSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { attempt, error: "Odśwież budżet i spróbuj ponownie." };
  const { requestKey, ...target } = input.data;
  const base = { attempt, term: `${target.billId}:${target.month}` };
  const intent = form.get("intent");

  if (intent === "undo") {
    const expenseId = z.uuid().safeParse(form.get("expenseId"));
    if (!expenseId.success) return { ...base, error: "Odśwież budżet i spróbuj ponownie." };
    const result = await undoPayment(userId, target.householdId, expenseId.data, requestKey).catch(rowLimitReached);
    if (result instanceof RowLimitError) return { ...base, error: result.message };
    revalidateBudget();
    if (result === "saved" || result === "already_cancelled") return { ...base, notice: "Cofnięto. Wydatek jest anulowany, a termin wrócił do zapłaty." };
    return { ...base, error: result === "has_refunds" ? "Ten wydatek ma już zapisany zwrot, więc nie można go cofnąć." : "Nie udało się cofnąć. Sprawdź wydatek w Budżecie." };
  }

  let command: SettleTerm;
  if (intent === "pay") {
    const payment = parsePayment(form);
    if (!payment.ok) return { ...base, fieldErrors: payment.fieldErrors, values: submittedBill(form) };
    command = { kind: "pay", requestKey, ...payment.payment };
  } else if (intent === "link") {
    const expenseId = z.uuid().safeParse(form.get("expenseId"));
    if (!expenseId.success) return { ...base, fieldErrors: { expenseId: "Wybierz wydatek z listy." } };
    command = { kind: "link", expenseId: expenseId.data };
  } else if (intent === "skip" || intent === "reopen") {
    command = { kind: intent };
  } else {
    const expectedMinor = parseAmount(form.get("expected"));
    if (expectedMinor === null) return { ...base, error: "Odśwież budżet i spróbuj ponownie." };
    command = { kind: "pay-usual", requestKey, expectedMinor };
  }

  const settled = await settleTerm(userId, { ...target, ...command }).catch(rowLimitReached);
  if (settled instanceof RowLimitError) return { ...base, error: settled.message, values: intent === "pay" ? submittedBill(form) : undefined };
  const { result, term } = settled;
  if (result !== "forbidden") revalidateBudget();
  if (result !== "saved") return { ...base, error: settleErrors[result], values: intent === "pay" ? submittedBill(form) : undefined };
  if (command.kind === "skip") return { ...base, notice: "Pominięto ten termin. Wydatek nie powstał." };
  if (command.kind === "reopen") return { ...base, notice: "Termin wrócił do zapłaty." };
  const paid = term && paidTerms(term.bill).find(({ month }) => month === target.month);
  if (!paid) return { ...base, notice: "Zapisano." };
  if (command.kind === "link") return { ...base, notice: `Dołączono wydatek: ${formatAmount(paid.amountMinor)}, ${dayText(paid.paidOn)}. Budżet się nie zmienił.` };
  const from = command.kind === "pay" && command.source === "goal" ? "z rezerwacji na cel" : paid.payerName === null ? "ze wspólnej puli" : `płatnik: ${paid.payerName}`;
  const when = paid.paidOn === householdDay() ? "dziś" : dayText(paid.paidOn);
  const change = paid.changeMinor === null || paid.changeMinor === 0n ? ""
    : ` To o ${formatAmount(paid.changeMinor < 0n ? -paid.changeMinor : paid.changeMinor)} ${paid.changeMinor > 0n ? "więcej" : "mniej"} niż ostatnio.`;
  return {
    ...base, notice: `Zapisano wydatek: ${formatAmount(paid.amountMinor)}, ${when}, ${from}.${change}`,
    expense: { id: paid.expenseId, month: paid.paidOn.slice(0, 7) },
  };
}
