/**
 * Recurring tasks: which day the next occurrence falls on. Pure; no database, no React, so the form uses it too.
 * Days are ISO calendar days and `today` is the household's day (see `todayInWarsaw`), so the clock change never matters.
 *
 * - `calendar`: a rule of the calendar's engine ("co wtorek"). Missed days are not caught up on: the next occurrence
 *   is never before today. They still count towards COUNT, as in the calendar.
 * - `completion`: a number of days, weeks or months after the day the task was really done.
 */
import { addDays, parseIsoDay } from "../../lib/iso-day";
import {
  isLastWeekdayOfMonth, isoWeekday, occurrencesBefore, occurrencesBetween, repeatLimits, type RepeatRule,
} from "../calendar/recurrence";

export const taskRepeatModes = ["calendar", "completion"] as const;
export const completionFrequencies = ["daily", "weekly", "monthly"] as const;
export type CompletionFrequency = (typeof completionFrequencies)[number];
export const completionFrequencyOf = (value: string): CompletionFrequency => completionFrequencies.find((item) => item === value) ?? "daily";

export type TaskRepeat =
  | { mode: "calendar"; rule: RepeatRule }
  | { mode: "completion"; frequency: CompletionFrequency; interval: number };

/** A saved series: a calendar rule also has the day it is counted from. */
export type TaskSeriesRule =
  | { mode: "calendar"; rule: RepeatRule; startDay: string }
  | Extract<TaskRepeat, { mode: "completion" }>;

/** The days of an open occurrence: the rule's own and the planned one (moved, or cleared by an older app version). */
export type OccurrenceDays = { seriesDay: string | null; plannedFor: string | null };

const latest = (...days: (string | null)[]) => days.reduce<string>((max, day) => day !== null && day > max ? day : max, "");

/** The first day on or after `day` the rule can start on: its next chosen weekday, or the month's last such weekday. */
export function firstDay(day: string, rule: RepeatRule): string {
  let start = day;
  if (rule.frequency === "weekly") {
    const weekdays = rule.weekdays ?? [];
    for (let step = 0; step < 7 && !weekdays.includes(isoWeekday(start)); step += 1) start = addDays(start, 1);
  }
  if (rule.frequency === "monthly" && rule.monthlyMode === "last_weekday") {
    while (!isLastWeekdayOfMonth(start)) start = addDays(start, 7);
  }
  return start;
}

/** `day` plus N days, weeks or months; a month without that day gives its last one (31 January + 1 month = 28 February). */
export function addInterval(day: string, frequency: CompletionFrequency, interval: number): string {
  if (frequency !== "monthly") return addDays(day, interval * (frequency === "weekly" ? 7 : 1));
  const date = parseIsoDay(day);
  const lastOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + interval + 1, 0));
  lastOfMonth.setUTCDate(Math.min(date.getUTCDate(), lastOfMonth.getUTCDate()));
  return lastOfMonth.toISOString().slice(0, 10);
}

const withinCalendar = (day: string) => day <= repeatLimits.lastDay ? day : null;

/**
 * The calendar rule's next day: after the current occurrence (its rule day and the day it was moved to, so neither
 * comes back) and not before today; `null` when the rule has ended.
 */
function nextRuleDay({ rule, startDay }: Extract<TaskSeriesRule, { mode: "calendar" }>, current: OccurrenceDays, today: string) {
  const after = latest(current.seriesDay, current.plannedFor);
  const from = latest(after === "" ? null : addDays(after, 1), today);
  return occurrencesBetween(startDay, rule, from, repeatLimits.lastDay, 1)[0] ?? null;
}

/** The day after completing the occurrence on `doneOn`; `null` when there is none. `today` differs only for a late repair. */
export function dayAfterCompletion(series: TaskSeriesRule, current: OccurrenceDays, doneOn: string, today = doneOn): string | null {
  if (series.mode === "calendar") return nextRuleDay(series, current, today);
  return withinCalendar(addInterval(doneOn, series.frequency, series.interval));
}

/** The day after "Pomiń tym razem"; without a completion to count from, `completion` counts from the skipped day or today. */
export function dayAfterSkip(series: TaskSeriesRule, current: OccurrenceDays, today: string): string | null {
  if (series.mode === "calendar") return nextRuleDay(series, current, today);
  return withinCalendar(addInterval(latest(current.plannedFor, today), series.frequency, series.interval));
}

/** The days a calendar series will show from `from` to `to`, after its open occurrence and after today. */
export function forecastDays(series: TaskSeriesRule, current: OccurrenceDays, today: string, from: string, to: string): string[] {
  if (series.mode !== "calendar") return [];
  const start = latest(addDays(latest(current.seriesDay, current.plannedFor, today), 1), from);
  return start > to ? [] : occurrencesBetween(series.startDay, series.rule, start, to);
}

/**
 * The repeat as the form shows it at an occurrence: "Po N razach" counts from that occurrence, like the rest of an edit.
 */
export function repeatFrom(series: TaskSeriesRule, seriesDay: string | null): TaskRepeat {
  if (series.mode === "completion") return { mode: "completion", frequency: series.frequency, interval: series.interval };
  const { rule, startDay } = series;
  if (rule.count === null || seriesDay === null) return { mode: "calendar", rule };
  return { mode: "calendar", rule: { ...rule, count: Math.max(1, rule.count - occurrencesBefore(startDay, rule, seriesDay)) } };
}

/** The repeat in one string: equal strings are the same repeat. The form sends the one it was opened with. */
export function repeatToken(repeat: TaskRepeat | null): string {
  if (!repeat) return "";
  if (repeat.mode === "completion") return ["completion", repeat.frequency, repeat.interval].join(":");
  const { frequency, interval, weekdays, monthlyMode, until, count } = repeat.rule;
  return ["calendar", frequency, interval, weekdays?.join("") ?? "", monthlyMode ?? "", until ?? "", count ?? ""].join(":");
}
