import { shiftMonth } from "./summary";

export const trendLength = 6;

/** Six calendar months ending with the chosen month, or with the current one when a future plan is open. */
export function expenseTrendMonths(month: string, currentMonth: string) {
  const last = month < currentMonth ? month : currentMonth;
  return Array.from({ length: trendLength }, (_, index) => shiftMonth(last, index - trendLength + 1));
}

/** Half-open date range `[from, until)` covering the trend months. */
export function expenseTrendRange(months: readonly string[]) {
  return { from: `${months[0]}-01`, until: `${shiftMonth(months[months.length - 1], 1)}-01` };
}
