import { addDays } from "../../lib/iso-day";
import type { CalendarItem, CalendarKind } from "../../modules/calendar/types";
import { formatExpenseTotal } from "../../modules/calendar/group";
import { dayMonthLabel, dayNumber, weekdayLabel, weekLabel } from "../_meal-plan/plan-text";

/** Polish plural: 1 wpis, 2–4 wpisy, 5+ wpisów (12–14 always the last form). */
function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const tens = count % 100;
  const units = count % 10;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

/** Filter chip and panel section names, in the fixed kind order. */
export const kindLabels: Record<CalendarKind, string> = {
  event: "Wydarzenia",
  task: "Zadania",
  bill: "Opłaty",
  meal: "Jadłospis",
  expiry: "Terminy",
  expenses: "Wydatki",
};

const monthYear = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric", timeZone: "UTC" });

/** "grudzień 2026" */
export const monthLabel = (month: string) => monthYear.format(new Date(`${month}-01T00:00:00Z`));

/** "7–13 grudnia 2026" */
export const rangeLabel = (days: readonly string[]) => weekLabel(days);

/** "Wtorek, 8 grudnia" */
export const dayLabel = (day: string) => `${weekdayLabel(day)}, ${dayMonthLabel(day)}`;

/** A day near today: "Dziś", "Jutro", otherwise "Czwartek, 10 grudnia". */
export function nearDayLabel(day: string, today: string): string {
  if (day === today) return "Dziś";
  if (day === addDays(today, 1)) return "Jutro";
  return dayLabel(day);
}

/** "1 wpis", "3 wpisy", "5 wpisów" */
export const entriesLabel = (count: number) => `${count} ${plural(count, "wpis", "wpisy", "wpisów")}`;

/** The accessible name of a day: "Wtorek, 8 grudnia: 3 wpisy" / "…: brak wpisów". */
export const dayName = (day: string, count: number) => `${dayLabel(day)}: ${count === 0 ? "brak wpisów" : entriesLabel(count)}`;

/** What a chip says: the title with the time before it, or the day total for expenses ("Wydatki", "184,50 zł"). */
export function chipParts(item: CalendarItem): { lead: string | null; text: string } {
  if (item.kind === "expenses") return { lead: "Wydatki", text: formatExpenseTotal(item.totalMinor) };
  return { lead: item.kind === "event" || item.kind === "task" ? item.time : null, text: item.title };
}

/** A run of empty agenda days: "Środa, 9 grudnia" or "9–11 grudnia". */
export function emptyRunLabel(days: readonly string[]): string {
  if (days.length === 1) return dayLabel(days[0]);
  const first = days[0];
  const last = days[days.length - 1];
  if (first.slice(0, 7) === last.slice(0, 7)) return `${dayNumber(first)}–${dayMonthLabel(last)}`;
  return `${dayMonthLabel(first)} – ${dayMonthLabel(last)}`;
}

/** "3 wydatki" */
export const expenseCountLabel = (count: number) => `${count} ${plural(count, "wydatek", "wydatki", "wydatków")}`;
