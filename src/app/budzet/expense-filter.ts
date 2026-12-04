/** Filters of the expense list and the net cost of a purchase; pure so they can be tested without the page. */

export type ExpenseFilter = { kind: "all" } | { kind: "pool" } | { kind: "goal" } | { kind: "payer"; name: string };

/**
 * `?platnik=` values: `pula`, `cel` or `osoba:<name>`. People are prefixed so a member called "pula" stays a person.
 * Expenses keep only the payer's display name, so two members with the same name share one filter.
 */
export function parseExpenseFilter(value: string | undefined): ExpenseFilter {
  if (value === undefined) return { kind: "all" };
  if (value === "pula") return { kind: "pool" };
  if (value === "cel") return { kind: "goal" };
  return { kind: "payer", name: value.startsWith("osoba:") ? value.slice("osoba:".length) : value };
}

export function matchesFilter(expense: { payerName: string | null; goalTitle: string | null }, filter: ExpenseFilter) {
  if (filter.kind === "all") return true;
  if (filter.kind === "pool") return expense.payerName === null && expense.goalTitle === null;
  if (filter.kind === "goal") return expense.goalTitle !== null;
  return expense.payerName === filter.name;
}

/** Refunds of earlier purchases carry the payer but not the goal, so a pool refund also shows under the goal filter. */
export function matchesRefundFilter(refund: { payerName: string | null }, filter: ExpenseFilter) {
  if (filter.kind === "all") return true;
  if (filter.kind === "payer") return refund.payerName === filter.name;
  return refund.payerName === null;
}

export const isCanceled = (expense: { adjustments: { kind: string }[] }) => expense.adjustments.some(({ kind }) => kind === "cancellation");

/** What the purchase still costs: nothing once cancelled, otherwise its amount minus refunds received. */
export function netAmount(expense: { amountMinor: bigint; adjustments: { kind: string; amountMinor: bigint }[] }) {
  if (isCanceled(expense)) return 0n;
  return expense.adjustments.reduce((total, item) => total - (item.kind === "refund" ? item.amountMinor : 0n), expense.amountMinor);
}
