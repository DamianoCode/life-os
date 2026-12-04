export const trendLength = 6;

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Six calendar months ending with the chosen month, or with the current one when a future plan is open. */
export function expenseTrendMonths(month: string, currentMonth: string) {
  const last = month < currentMonth ? month : currentMonth;
  return Array.from({ length: trendLength }, (_, index) => shiftMonth(last, index - trendLength + 1));
}

/** Half-open date range `[from, until)` covering the trend months. */
export function expenseTrendRange(months: readonly string[]) {
  return { from: `${months[0]}-01`, until: `${shiftMonth(months[months.length - 1], 1)}-01` };
}
