import type { MealSlot } from "@/modules/meal-plan/vocabulary";

/** Meal names live in the UI; the database only knows the ids. */
export const slotLabels: Record<MealSlot, string> = {
  sniadanie: "Śniadanie",
  obiad: "Obiad",
  kolacja: "Kolacja",
  przekaska: "Przekąska",
};

const weekdays = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
const shortWeekdays = ["pon.", "wt.", "śr.", "czw.", "pt.", "sob.", "niedz."];

const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const date = (day: string) => new Date(`${day}T00:00:00Z`);
const weekdayIndex = (day: string) => (date(day).getUTCDay() + 6) % 7;

/** "Poniedziałek" */
export const weekdayLabel = (day: string) => weekdays[weekdayIndex(day)];
/** "pon." */
export const shortWeekdayLabel = (day: string) => shortWeekdays[weekdayIndex(day)];
/** "7 grudnia" */
export const dayMonthLabel = (day: string) => dayMonth.format(date(day));
/** "7" */
export const dayNumber = (day: string) => String(date(day).getUTCDate());
/** "Poniedziałek, 7 grudnia" */
export const dayLabel = (day: string) => `${weekdayLabel(day)}, ${dayMonthLabel(day)}`;
/** "Poniedziałek, obiad": the name of one cell of the week (unique within a week). */
export const cellLabel = (day: string, slot: MealSlot) => `${weekdayLabel(day)}, ${slotLabels[slot].toLowerCase()}`;

/** "7–13 grudnia 2026", "30 listopada – 6 grudnia 2026", "28 grudnia 2026 – 3 stycznia 2027". */
export function weekLabel(days: readonly string[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  const [firstYear, firstMonth] = first.split("-");
  const [lastYear, lastMonth] = last.split("-");
  if (firstYear !== lastYear) return `${dayMonthLabel(first)} ${firstYear} – ${dayMonthLabel(last)} ${lastYear}`;
  if (firstMonth !== lastMonth) return `${dayMonthLabel(first)} – ${dayMonthLabel(last)} ${lastYear}`;
  return `${dayNumber(first)}–${dayMonthLabel(last)} ${lastYear}`;
}
