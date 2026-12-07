import { householdTimeZone } from "../../lib/warsaw-date";

const hourFormat = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: householdTimeZone });
const dayFormat = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Hour of the day (0–23) in the household's time zone. */
export function warsawHour(now = new Date()) {
  return Number(hourFormat.format(now)) % 24;
}

/** "Dzień dobry" from 5:00, "Dobry wieczór" from 18:00 until the night is over. */
export function greeting(now = new Date()) {
  const hour = warsawHour(now);
  return hour >= 5 && hour < 18 ? "Dzień dobry" : "Dobry wieczór";
}

/** First word of the account name, for a greeting that reads like speech. */
export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** ISO day (`YYYY-MM-DD`) as "poniedziałek, 7 grudnia". */
export function formatPulpitDay(day: string) {
  return dayFormat.format(new Date(`${day}T00:00:00Z`));
}
