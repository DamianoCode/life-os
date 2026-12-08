/**
 * Meal-plan weeks: ISO 8601 weeks, Monday to Sunday, written "YYYY-Www" ("2026-W50").
 * The year is the ISO week-year (the year of the week's Thursday), so 2027-01-01 belongs to "2026-W53".
 * Pure UTC date math on ISO calendar days; no time zones.
 */
import { addDays, parseIsoDay } from "../../lib/iso-day";

const weekPattern = /^(\d{4})-W(\d{2})$/;

/** Monday = 0 … Sunday = 6. */
const weekdayIndex = (date: Date) => (date.getUTCDay() + 6) % 7;

const pad = (value: number, length: number) => String(value).padStart(length, "0");

/** The ISO week containing an ISO calendar day. Throws RangeError for an invalid day. */
export function weekOf(day: string): string {
  const date = parseIsoDay(day);
  const thursday = parseIsoDay(addDays(day, 3 - weekdayIndex(date)));
  const year = thursday.getUTCFullYear();
  const dayOfYear = (thursday.getTime() - Date.UTC(year, 0, 1)) / 86_400_000;
  return `${pad(year, 4)}-W${pad(Math.floor(dayOfYear / 7) + 1, 2)}`;
}

/** Monday of ISO week 1: the week containing 4 January. */
function firstMonday(year: number): string {
  const january4 = `${pad(year, 4)}-01-04`;
  return addDays(january4, -weekdayIndex(parseIsoDay(january4)));
}

/** 52 or 53: a year has week 53 exactly when 28 December falls in it. */
function weeksInYear(year: number): number {
  return weekOf(`${pad(year, 4)}-12-28`).endsWith("W53") ? 53 : 52;
}

function parseWeek(week: string): { year: number; number: number } {
  const match = weekPattern.exec(week);
  if (!match) throw new RangeError(`Expected ISO week YYYY-Www, got ${JSON.stringify(week)}`);
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (year < 1 || number < 1 || number > weeksInYear(year)) {
    throw new RangeError(`Invalid ISO week ${JSON.stringify(week)}`);
  }
  return { year, number };
}

function mondayOf(week: string): string {
  const { year, number } = parseWeek(week);
  return addDays(firstMonday(year), (number - 1) * 7);
}

/** The seven ISO days of a week, Monday to Sunday. Throws RangeError for an invalid week. */
export function weekDays(week: string): string[] {
  const monday = mondayOf(week);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** The week `by` weeks later (negative: earlier), across year boundaries. */
export function shiftWeek(week: string, by: number): string {
  if (!Number.isInteger(by)) throw new RangeError(`Expected a whole number of weeks, got ${by}`);
  return weekOf(addDays(mondayOf(week), by * 7));
}

/** A `?week=` value: a valid week as given, anything else (missing, malformed, W54…) the week of `today`. */
export function parseWeekParam(value: unknown, today: string): string {
  if (typeof value === "string") {
    try {
      parseWeek(value);
      return value;
    } catch {
      // fall through to the current week
    }
  }
  return weekOf(today);
}

/** First (Monday) and last (Sunday) day of a week, inclusive. Throws RangeError for an invalid week. */
export function weekRange(week: string): { from: string; to: string } {
  const from = mondayOf(week);
  return { from, to: addDays(from, 6) };
}
