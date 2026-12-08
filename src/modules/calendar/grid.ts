/**
 * Calendar ranges: the month grid, the agenda window and the week view, plus URL parameter parsing.
 * Pure UTC date math on ISO calendar days ("YYYY-MM-DD"); "today" is always passed in by the caller.
 */
import { addDays, parseIsoDay } from "../../lib/iso-day";
import { weekOf, weekRange } from "../meal-plan/week";

export const calendarViews = ["miesiac", "tydzien", "agenda"] as const;
export type CalendarView = (typeof calendarViews)[number];

export type DayRange = { from: string; to: string };
export type MonthGridDay = { date: string; inMonth: boolean };

/** Six rows of seven days: every month fits, and the grid never changes height between months. */
export const monthGridDays = 42;

const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** A `?month=` value: "YYYY-MM" with a year in 2000–2100 as given, anything else the month of `today`. */
export function parseMonthParam(value: unknown, today: string): string {
  if (typeof value === "string") {
    const match = monthPattern.exec(value);
    if (match && Number(match[1]) >= 2000 && Number(match[1]) <= 2100) return value;
  }
  return today.slice(0, 7);
}

/** A `?widok=` value: one of the calendar views, anything else the month view. */
export function parseCalendarView(value: unknown): CalendarView {
  return calendarViews.find((view) => view === value) ?? "miesiac";
}

/**
 * The 42 days shown for a month: six Monday-to-Sunday rows starting on the Monday on or before the 1st
 * (a month starting on Monday begins on that day), with trailing days of the neighbouring months marked
 * `inMonth: false`. Throws RangeError for a malformed month.
 */
export function monthGrid(month: string): { days: MonthGridDay[] } & DayRange {
  if (!monthPattern.test(month)) throw new RangeError(`Expected month YYYY-MM, got ${JSON.stringify(month)}`);
  const first = `${month}-01`;
  const from = addDays(first, -((parseIsoDay(first).getUTCDay() + 6) % 7));
  const days = Array.from({ length: monthGridDays }, (_, index) => {
    const date = addDays(from, index);
    return { date, inMonth: date.startsWith(month) };
  });
  return { days, from, to: days[days.length - 1].date };
}

/** The agenda window: `days` days starting today, inclusive on both ends. */
export function agendaRange(today: string, days = 14): DayRange {
  if (!Number.isInteger(days) || days < 1) throw new RangeError(`Expected a positive whole number of days, got ${days}`);
  parseIsoDay(today);
  return { from: today, to: addDays(today, days - 1) };
}

/** Monday to Sunday of the ISO week containing `day`. Throws RangeError for an invalid day. */
export function weekRangeOf(day: string): DayRange {
  return weekRange(weekOf(day));
}

/** Every ISO day from `from` to `to`, inclusive; empty when `to` is before `from`. */
export function daysBetween({ from, to }: DayRange): string[] {
  const days: string[] = [];
  parseIsoDay(to);
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
