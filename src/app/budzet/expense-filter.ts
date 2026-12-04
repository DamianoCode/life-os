/** Filters of the expense list and the net cost of a purchase; pure so they can be tested without the page. */

export type ExpenseFilter = { kind: "all" } | { kind: "pool" } | { kind: "goal" } | { kind: "payer"; id: string };

/**
 * `?platnik=` values: `pula`, `cel` or `osoba:<user id>`. People are matched by id, so two members with one name stay apart.
 */
export function parseExpenseFilter(value: string | undefined): ExpenseFilter {
  if (value === undefined) return { kind: "all" };
  if (value === "pula") return { kind: "pool" };
  if (value === "cel") return { kind: "goal" };
  return { kind: "payer", id: value.startsWith("osoba:") ? value.slice("osoba:".length) : value };
}

export function matchesFilter(expense: { payerId: string | null; goalTitle: string | null }, filter: ExpenseFilter) {
  if (filter.kind === "all") return true;
  if (filter.kind === "pool") return expense.payerId === null && expense.goalTitle === null;
  if (filter.kind === "goal") return expense.goalTitle !== null;
  return expense.payerId === filter.id;
}

/** Refunds of earlier purchases carry the payer but not the goal, so a pool refund also shows under the goal filter. */
export function matchesRefundFilter(refund: { payerId: string | null }, filter: ExpenseFilter) {
  if (filter.kind === "all") return true;
  if (filter.kind === "payer") return refund.payerId === filter.id;
  return refund.payerId === null;
}

export const isCanceled = (expense: { adjustments: { kind: string }[] }) => expense.adjustments.some(({ kind }) => kind === "cancellation");

/** What the purchase still costs: nothing once cancelled, otherwise its amount minus refunds received. */
export function netAmount(expense: { amountMinor: bigint; adjustments: { kind: string; amountMinor: bigint }[] }) {
  if (isCanceled(expense)) return 0n;
  return expense.adjustments.reduce((total, item) => total - (item.kind === "refund" ? item.amountMinor : 0n), expense.amountMinor);
}
