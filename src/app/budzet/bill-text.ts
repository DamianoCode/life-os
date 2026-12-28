import { addDays } from "../../lib/iso-day";
import { dayText } from "../../modules/budget/bills/day-text";
import { monthEndDay } from "../../modules/budget/bills/input";
import type { BillVersion } from "../../modules/budget/bills/schedule";
import { formatAmount } from "../../modules/budget/plan";

export const intervalLabels: Record<number, string> = {
  1: "co miesiąc", 2: "co 2 miesiące", 3: "co kwartał", 6: "co pół roku", 12: "co rok",
};

const monthNames = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });

/** "co miesiąc 10.", "co kwartał, ostatniego dnia miesiąca", "co rok 14 marca" */
export function rhythmLabel({ intervalMonths, dueDay, firstMonth }: Pick<BillVersion, "intervalMonths" | "dueDay" | "firstMonth">): string {
  const every = intervalLabels[intervalMonths] ?? `co ${intervalMonths} mies.`;
  if (dueDay === monthEndDay) return `${every}, ostatniego dnia miesiąca`;
  if (intervalMonths !== 12) return `${every} ${dueDay}.`;
  // A leap year, so "29 lutego" is said as it was entered.
  return `${every} ${monthNames.format(new Date(Date.UTC(2024, Number(firstMonth.slice(5)) - 1, dueDay)))}`;
}

/** "ok. 210,00 zł" for an estimate. */
export const billAmount = (amount: bigint, estimated: boolean) => `${estimated ? "ok. " : ""}${formatAmount(amount)}`;

/** "dziś", "jutro", "10 grudnia", "10 stycznia 2027" */
export function dueLabel(day: string, today: string): string {
  if (day === today) return "dziś";
  if (day === addDays(today, 1)) return "jutro";
  return dayText(day, today.slice(0, 4));
}

/** "o 12,00 zł więcej niż poprzednio"; nothing for the first payment or the same amount. */
export function changeLabel(change: bigint | null): string | null {
  if (change === null) return null;
  if (change === 0n) return "tyle samo co poprzednio";
  return `o ${formatAmount(change < 0n ? -change : change)} ${change > 0n ? "więcej" : "mniej"} niż poprzednio`;
}
