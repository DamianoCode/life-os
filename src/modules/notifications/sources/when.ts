import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw } from "../../../lib/warsaw-date";

const minuteMs = 60_000;
/** A reminder missed (a restart, no network) still helps for an hour; one set ahead, as long as the thing has not begun. */
export const reminderLateMs = 60 * minuteMs;

/** When the reminder of something starting at `start` is due and until when it makes sense. */
export function reminderWindow(start: Date, lead: number): { due: Date; expires: Date } {
  const due = new Date(start.getTime() - lead * minuteMs);
  return { due, expires: new Date(Math.max(start.getTime(), due.getTime() + reminderLateMs)) };
}

const dayFormat = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "Dziś o 15:00", "Jutro", "Czwartek, 3 grudnia o 8:00" */
export function whenText(day: string, time: string | null, now: Date): string {
  const today = todayInWarsaw(now);
  const name = day === today ? "dziś" : day === addDays(today, 1) ? "jutro" : day === addDays(today, -1) ? "wczoraj"
    : dayFormat.format(new Date(`${day}T00:00:00Z`));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}${time ? ` o ${clock(time)}` : ""}`;
}

/** `08:05` → `8:05` */
export const clock = (time: string) => time.replace(/^0/, "");
