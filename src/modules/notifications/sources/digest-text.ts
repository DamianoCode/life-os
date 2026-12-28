/** The morning digest without the database: when it is due and what it says. */
import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw, warsawInstant } from "../../../lib/warsaw-date";
import type { Message } from "../message";
import { afterQuiet } from "../quiet";
import type { NotificationSettings } from "../settings-form";
import { clock } from "./when";

const digestLateMs = 4 * 60 * 60_000;

export type DigestContent = {
  today: string;
  tasks: string[];
  overdue: string[];
  events: { title: string; time: string | null }[];
  bills: { name: string; overdue: boolean }[];
  meals: string[];
  expiring: { name: string; day: string }[];
};

function counted(count: number, one: string, few: string, many: string): string {
  const units = count % 10;
  const tens = count % 100;
  return `${count} ${count === 1 ? one : units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many}`;
}

const listed = 3;
/** The first few names and how many more there are. */
function names(items: readonly string[]): string {
  const rest = items.length - listed;
  return items.slice(0, listed).join(", ") + (rest > 0 ? ` i jeszcze ${rest}` : "");
}

/** The digest's text, or `null` when there is nothing in it. */
export function digestMessage({ today, tasks, overdue, events, bills, meals, expiring }: DigestContent): Message | null {
  const counts = [
    tasks.length > 0 && counted(tasks.length, "zadanie", "zadania", "zadań"),
    overdue.length > 0 && counted(overdue.length, "zaległe", "zaległe", "zaległych"),
    events.length > 0 && counted(events.length, "wydarzenie", "wydarzenia", "wydarzeń"),
    bills.length > 0 && counted(bills.length, "opłata", "opłaty", "opłat"),
  ].filter(Boolean);
  const day = (value: string) => value === today ? "dziś" : value === addDays(today, 1) ? "jutro" : `${Number(value.slice(8))}.${value.slice(5, 7)}`;
  const lines = [
    events.length > 0 && names(events.map(({ time, title }) => time ? `${clock(time)} ${title}` : title)),
    tasks.length > 0 && `Zadania: ${names(tasks)}`,
    overdue.length > 0 && `Zaległe: ${names(overdue)}`,
    bills.length > 0 && `Opłaty: ${names(bills.map(({ name, overdue: late }) => late ? `${name} (zaległa)` : name))}`,
    meals.length > 0 && `Jadłospis: ${names(meals)}`,
    expiring.length > 0 && `Kończy się termin: ${names(expiring.map((item) => `${item.name} (${day(item.day)})`))}`,
  ].filter(Boolean);
  if (lines.length === 0) return null;
  return { title: counts.length > 0 ? `Dziś: ${counts.join(", ")}` : "Dziś w domu", body: lines.join("\n"), path: "/" };
}

/** Today's digest: at the chosen time, or when the quiet hours it falls into end; `null` when there is none today. */
export function digestWindow(now: Date, { digestTime, digestSetAt, quiet }: Pick<NotificationSettings, "digestTime" | "digestSetAt" | "quiet">) {
  const today = todayInWarsaw(now);
  // One set for the evening's quiet hours comes the next morning, about that day.
  for (const day of [addDays(today, -1), today]) {
    const chosen = warsawInstant(day, digestTime);
    const due = afterQuiet(chosen, quiet);
    if (todayInWarsaw(due) === today && !(digestSetAt && chosen < digestSetAt)) {
      return { today, due, expires: new Date(due.getTime() + digestLateMs) };
    }
  }
  return null;
}
