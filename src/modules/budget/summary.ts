import { getExpenseComparison } from "./comparison";
import { lastDayOfMonth } from "./plan";
import type { BudgetPlan } from "./service";

/** Share of the limit at which a category is shown as close to its limit. */
export const nearLimitPercent = 85;

export function budgetOverview(budget: BudgetPlan) {
  const totals = getExpenseComparison(budget);
  const reservedMinor = budget.savings.reduce((total, goal) => total + goal.reservedMinor, 0n);
  const plannedSavingsMinor = budget.savings.reduce((total, goal) => total + goal.plannedMinor, 0n);
  const plannedContributionsMinor = budget.contributions.reduce((total, member) => total + member.amount, 0n)
    + budget.formerContributions.reduce((total, member) => total + member.plannedMinor, 0n);
  return {
    totals,
    reservedMinor,
    plannedSavingsMinor,
    plannedContributionsMinor,
    planBalanceMinor: plannedContributionsMinor - totals.totalLimit - plannedSavingsMinor,
    availableMinor: budget.pool.balance - reservedMinor,
    payers: budget.contributions.map(({ userId, name }) => ({ userId, name })),
  };
}

/** Sum of amounts, or `null` when any of them is not a valid amount. */
export function sumAmounts(amounts: readonly (bigint | null)[]) {
  return amounts.reduce<bigint | null>((total, amount) => total === null || amount === null ? null : total + amount, 0n);
}

/** Planned contributions minus category limits and planned savings. `null` when any input is not a valid amount. */
export function planBalance({ contributions, limits, plannedSavings }: {
  contributions: readonly (bigint | null)[];
  limits: readonly (bigint | null)[];
  plannedSavings: bigint;
}) {
  const income = sumAmounts(contributions);
  const spending = sumAmounts(limits);
  return income === null || spending === null ? null : income - spending - plannedSavings;
}

export function planBalanceLabel(balance: bigint | null) {
  if (balance === null) return "Saldo planu";
  return balance < 0n ? "Planowany niedobór" : balance > 0n ? "Planowana nadwyżka" : "Plan zrównoważony";
}

export function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The twelve months of the given month's year, from January. */
export function monthsOfYear(month: string) {
  return Array.from({ length: 12 }, (_, index) => `${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}`);
}

export type MonthPhase = "past" | "current" | "future";

/**
 * Where the chosen month stands relative to the household day (`YYYY-MM-DD`).
 * For the current month `daysLeft` counts today, so the per-day amount is what can still be spent each day including today.
 */
export function monthProgress(month: string, today: string) {
  const currentMonth = today.slice(0, 7);
  const phase: MonthPhase = month < currentMonth ? "past" : month > currentMonth ? "future" : "current";
  const days = Number(lastDayOfMonth(month).slice(8));
  const daysLeft = phase === "current" ? days - Number(today.slice(8)) + 1 : phase === "future" ? days : 0;
  return { phase, days, daysLeft };
}

/** Share of `part` in `whole` as a percentage clamped to 0–100, for drawing a bar. */
export function barShare(part: bigint, whole: bigint) {
  if (whole <= 0n) return part > 0n ? 100 : 0;
  if (part <= 0n) return 0;
  return Math.min(100, Number((part * 1000n) / whole) / 10);
}

/**
 * Month (`YYYY-MM`) in which the goal is reached if `perMonth` is set aside every month, counting `month` as the first one.
 * `null` without a monthly amount or when nothing is missing.
 */
export function goalForecast(missing: bigint, perMonth: bigint, month: string) {
  if (missing <= 0n || perMonth <= 0n) return null;
  const months = Number((missing + perMonth - 1n) / perMonth);
  return shiftMonth(month, months - 1);
}
