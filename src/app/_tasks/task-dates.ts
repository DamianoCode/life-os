import { addDays } from "../../modules/tasks/grouping";

const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("pl-PL", { weekday: "long", timeZone: "UTC" });

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/**
 * How a planned day reads in a task row, relative to the household's `today` (both ISO `YYYY-MM-DD`).
 * Yesterday, today and tomorrow are words; the next few days are weekday names; anything else is a date,
 * with the year only when it differs from this year.
 */
export function taskDateLabel(plannedFor: string, today: string): string {
  if (plannedFor === addDays(today, -1)) return "wczoraj";
  if (plannedFor === today) return "dziś";
  if (plannedFor === addDays(today, 1)) return "jutro";
  if (plannedFor > today && plannedFor <= addDays(today, 6)) return weekday.format(utc(plannedFor));
  return (plannedFor.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(utc(plannedFor));
}

/** Polish count noun: 1 zadanie, 2–4 zadania, 5+ zadań (12–14 zadań). */
export function taskCount(count: number) {
  const tens = count % 100;
  const ones = count % 10;
  const noun = count === 1 ? "zadanie" : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? "zadania" : "zadań";
  return `${count} ${noun}`;
}
