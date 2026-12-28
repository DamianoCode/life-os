/**
 * Repeating events: the rule, its expansion into occurrence days and the exceptions of single occurrences.
 * A small subset of RFC 5545 RRULE (FREQ, INTERVAL, BYDAY, BYMONTHDAY, UNTIL, COUNT) over local calendar days,
 * pure UTC date math on ISO days ("YYYY-MM-DD"); no database, no React, so the form can use it too.
 *
 * - The start day (DTSTART) is always the first occurrence: validation keeps it on the rule.
 * - Monthly and yearly rules take their day from the start day; a month without that day (the 31st, the 5th Tuesday)
 *   or a year without 29 February is skipped, as RFC 5545 (and Google Calendar) do. Skipped days are not counted.
 * - COUNT counts occurrences of the rule, before exceptions (EXDATE) take any away.
 * - Weeks start on Monday (WKST=MO), which matters for "every 2 weeks" with several weekdays.
 */
import { addDays, parseIsoDay } from "../../lib/iso-day";

export const repeatFrequencies = ["daily", "weekly", "monthly", "yearly"] as const;
export type RepeatFrequency = (typeof repeatFrequencies)[number];
/** Monthly by the start day's number ("15."), its weekday and week ("2. wtorek") or the last such weekday. */
export const monthlyModes = ["day", "weekday", "last_weekday"] as const;
export type MonthlyMode = (typeof monthlyModes)[number];

export type RepeatRule = {
  frequency: RepeatFrequency;
  /** Every N days, weeks, months or years. */
  interval: number;
  /** Weekly only: ISO weekdays 1 (Monday) to 7 (Sunday), ascending, never empty. */
  weekdays: number[] | null;
  /** Monthly only. */
  monthlyMode: MonthlyMode | null;
  /** The last day an occurrence may fall on; never together with `count`. */
  until: string | null;
  /** How many occurrences the series has; never together with `until`. */
  count: number | null;
};

/** Limits of a rule; the database CHECKs repeat them. */
export const repeatLimits = { maxInterval: 99, maxCount: 999, lastDay: "2100-12-31" } as const;
/** At most this many event occurrences come back for one calendar range (a 42-day range never gets close). */
export const maxOccurrencesPerRange = 1000;

const dayMs = 86_400_000;
const toNumber = (day: string) => parseIsoDay(day).getTime() / dayMs;
const fromNumber = (value: number) => new Date(value * dayMs).toISOString().slice(0, 10);

/** ISO weekday of a day: 1 Monday … 7 Sunday. */
export function isoWeekday(day: string): number {
  return ((parseIsoDay(day).getUTCDay() + 6) % 7) + 1;
}

const daysInMonth = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
const isoOf = (year: number, month0: number, dayOfMonth: number) => new Date(Date.UTC(year, month0, dayOfMonth)).toISOString().slice(0, 10);

/** Which of its weekday in the month a day is: 1 for days 1–7, … 5 for days 29–31. */
export function weekdayOrdinal(day: string): number {
  return Math.ceil(parseIsoDay(day).getUTCDate() / 7);
}

/** True when no later day of the same month falls on the same weekday ("ostatni piątek"). */
export function isLastWeekdayOfMonth(day: string): boolean {
  const date = parseIsoDay(day);
  return date.getUTCDate() + 7 > daysInMonth(date.getUTCFullYear(), date.getUTCMonth());
}

/** The day of month `month0` (0-based) in `year` a monthly rule lands on, or null when that month has none. */
function monthlyDay(start: string, mode: MonthlyMode, year: number, month0: number): string | null {
  const startDate = parseIsoDay(start);
  const length = daysInMonth(year, month0);
  if (mode === "day") {
    const dayOfMonth = startDate.getUTCDate();
    return dayOfMonth <= length ? isoOf(year, month0, dayOfMonth) : null;
  }
  const weekday = isoWeekday(start);
  const firstWeekday = isoWeekday(isoOf(year, month0, 1));
  const first = 1 + ((weekday - firstWeekday + 7) % 7);
  if (mode === "last_weekday") return isoOf(year, month0, first + Math.floor((length - first) / 7) * 7);
  const dayOfMonth = first + (weekdayOrdinal(start) - 1) * 7;
  return dayOfMonth <= length ? isoOf(year, month0, dayOfMonth) : null;
}

/** The occurrence days of one period (a day, a week, a month, a year), in order; may be empty. */
function periodDays(start: string, rule: RepeatRule, period: number): string[] {
  const step = period * rule.interval;
  switch (rule.frequency) {
    case "daily": return [addDays(start, step)];
    case "weekly": {
      const monday = toNumber(start) - (isoWeekday(start) - 1) + step * 7;
      return (rule.weekdays ?? [isoWeekday(start)]).map((weekday) => fromNumber(monday + weekday - 1))
        .filter((day) => day >= start);
    }
    case "monthly": {
      const date = parseIsoDay(start);
      const index = date.getUTCFullYear() * 12 + date.getUTCMonth() + step;
      const day = monthlyDay(start, rule.monthlyMode ?? "day", Math.floor(index / 12), index % 12);
      return day ? [day] : [];
    }
    case "yearly": {
      const date = parseIsoDay(start);
      const year = date.getUTCFullYear() + step;
      const dayOfMonth = date.getUTCDate();
      return dayOfMonth <= daysInMonth(year, date.getUTCMonth()) ? [isoOf(year, date.getUTCMonth(), dayOfMonth)] : [];
    }
  }
}

/** A period at or before the one containing `day`, so iteration from it misses nothing. */
function periodNear(start: string, rule: RepeatRule, day: string): number {
  if (day <= start) return 0;
  const from = parseIsoDay(day);
  const origin = parseIsoDay(start);
  const span = (() => {
    switch (rule.frequency) {
      case "daily": return toNumber(day) - toNumber(start);
      case "weekly": return Math.floor((toNumber(day) - toNumber(start)) / 7) - 1;
      case "monthly": return (from.getUTCFullYear() - origin.getUTCFullYear()) * 12 + from.getUTCMonth() - origin.getUTCMonth() - 1;
      case "yearly": return from.getUTCFullYear() - origin.getUTCFullYear() - 1;
    }
  })();
  return Math.max(0, Math.floor(span / rule.interval));
}

/**
 * The rule's occurrence days from `from` to `to` (inclusive), ascending, before exceptions. A series that
 * does not repeat (`rule` null) has the start day only. Stops at `until`, after `count` occurrences,
 * at 2100-12-31 and after `limit` days.
 */
export function occurrencesBetween(
  start: string, rule: RepeatRule | null, from: string, to: string, limit = Number.POSITIVE_INFINITY,
): string[] {
  parseIsoDay(from);
  parseIsoDay(to);
  if (!rule) return start >= from && start <= to ? [start] : [];
  let last = to < repeatLimits.lastDay ? to : repeatLimits.lastDay;
  if (rule.until !== null && rule.until < last) last = rule.until;
  const result: string[] = [];
  if (from > last) return result;

  // With COUNT every earlier occurrence matters, so walk from the start; otherwise jump close to `from`.
  let seen = 0;
  for (let period = rule.count === null ? periodNear(start, rule, from) : 0; ; period += 1) {
    const days = periodDays(start, rule, period);
    // A period may be empty (no 31st, no 29 February): its first day still tells when the walk has passed the end.
    if ((days[0] ?? periodProbe(start, rule, period)) > last) return result;
    for (const day of days) {
      if (rule.count !== null && seen >= rule.count) return result;
      seen += 1;
      if (day > last) return result;
      if (day >= from) {
        result.push(day);
        if (result.length >= limit) return result;
      }
    }
  }
}

/** The first day of an empty period, to know when iteration has passed the end. */
function periodProbe(start: string, rule: RepeatRule, period: number): string {
  const date = parseIsoDay(start);
  const step = period * rule.interval;
  if (rule.frequency === "daily") return addDays(start, step);
  if (rule.frequency === "weekly") return fromNumber(toNumber(start) - (isoWeekday(start) - 1) + step * 7);
  if (rule.frequency === "yearly") return isoOf(date.getUTCFullYear() + step, date.getUTCMonth(), 1);
  const index = date.getUTCFullYear() * 12 + date.getUTCMonth() + step;
  return isoOf(Math.floor(index / 12), index % 12, 1);
}

/** Whether `day` is an occurrence of the series (exceptions aside). */
export function isOccurrence(start: string, rule: RepeatRule | null, day: string): boolean {
  return occurrencesBetween(start, rule, day, day, 1).length === 1;
}

/** How many occurrences come before `day` (exceptions aside). */
export function occurrencesBefore(start: string, rule: RepeatRule | null, day: string): number {
  if (day <= start) return 0;
  return occurrencesBetween(start, rule, start, addDays(day, -1)).length;
}

/**
 * Whether a rule can start on `start`: the start day must itself be an occurrence (a weekly rule includes its
 * weekday; "ostatni piątek" starts on a last Friday), and `until` cannot come before it.
 */
export function ruleProblem(start: string, rule: RepeatRule): "weekday" | "last_weekday" | "until" | null {
  if (rule.frequency === "weekly" && !(rule.weekdays ?? []).includes(isoWeekday(start))) return "weekday";
  if (rule.frequency === "monthly" && rule.monthlyMode === "last_weekday" && !isLastWeekdayOfMonth(start)) return "last_weekday";
  if (rule.until !== null && rule.until < start) return "until";
  return null;
}

export function sameRule(left: RepeatRule | null, right: RepeatRule | null): boolean {
  if (left === null || right === null) return left === right;
  return left.frequency === right.frequency && left.interval === right.interval
    && (left.weekdays ?? []).join() === (right.weekdays ?? []).join()
    && left.monthlyMode === right.monthlyMode && left.until === right.until && left.count === right.count;
}

/** Weekdays as stored: bit 0 Monday … bit 6 Sunday. */
export function weekdaysToMask(weekdays: readonly number[]): number {
  return weekdays.reduce((mask, weekday) => mask | (1 << (weekday - 1)), 0);
}

export function maskToWeekdays(mask: number): number[] {
  return [1, 2, 3, 4, 5, 6, 7].filter((weekday) => (mask & (1 << (weekday - 1))) !== 0);
}

/** What an occurrence shows: the series' own fields, or those of its changed copy. */
export type OccurrenceFields = {
  day: string;
  startTime: string | null;
  endTime: string | null;
  title: string;
  location: string | null;
  note: string | null;
};

/** One occurrence date changed ("Tylko to wydarzenie") or taken away (RECURRENCE-ID, EXDATE). */
export type OccurrenceException =
  | { occurrenceDay: string; cancelled: true }
  | ({ occurrenceDay: string; cancelled: false } & OccurrenceFields);

export type Occurrence = OccurrenceFields & {
  /** The rule's date of this occurrence (RECURRENCE-ID); `day` differs when only this one was moved. */
  occurrence: string;
  /** Only this occurrence was changed. */
  changed: boolean;
};

/**
 * The occurrences of one series shown from `from` to `to`: the rule's days with cancelled ones taken away,
 * changed ones replaced (a moved occurrence shows on its new day, also when its rule day is outside the range).
 * Exceptions on days the rule no longer has are ignored. Sorted by day (then rule date); `limit` cuts only after
 * exceptions were applied, so a cancelled first occurrence never hides the ones after it.
 */
export function expandSeries(
  series: OccurrenceFields & { rule: RepeatRule | null },
  exceptions: readonly OccurrenceException[],
  from: string, to: string, limit = Number.POSITIVE_INFINITY,
): Occurrence[] {
  const { rule, ...fields } = series;
  const byDay = new Map(exceptions.map((exception) => [exception.occurrenceDay, exception]));
  const result: Occurrence[] = [];
  const add = (occurrence: string, exception: OccurrenceException | undefined) => {
    if (exception?.cancelled) return;
    const shown: Occurrence = exception
      ? { ...pickFields(exception), occurrence, changed: true }
      : { ...fields, day: occurrence, occurrence, changed: false };
    if (shown.day >= from && shown.day <= to) result.push(shown);
  };
  for (const day of occurrencesBetween(fields.day, rule, from, to)) add(day, byDay.get(day));
  for (const exception of exceptions) {
    if (exception.cancelled || exception.day < from || exception.day > to) continue;
    if (exception.occurrenceDay >= from && exception.occurrenceDay <= to) continue;
    if (isOccurrence(fields.day, rule, exception.occurrenceDay)) add(exception.occurrenceDay, exception);
  }
  result.sort((left, right) => left.day.localeCompare(right.day) || left.occurrence.localeCompare(right.occurrence));
  return result.slice(0, limit);
}

function pickFields({ day, startTime, endTime, title, location, note }: OccurrenceFields): OccurrenceFields {
  return { day, startTime, endTime, title, location, note };
}

/** The occurrence on rule day `occurrence`, or null when the series has no such occurrence (or it was cancelled). */
export function occurrenceOf(
  series: OccurrenceFields & { rule: RepeatRule | null },
  exceptions: readonly OccurrenceException[],
  occurrence: string,
): Occurrence | null {
  if (!isOccurrence(series.day, series.rule, occurrence)) return null;
  const exception = exceptions.find((item) => item.occurrenceDay === occurrence);
  if (exception?.cancelled) return null;
  if (exception) return { ...pickFields(exception), occurrence, changed: true };
  const { rule: _rule, ...fields } = series;
  return { ...fields, day: occurrence, occurrence, changed: false };
}

/** How far to look at first: most events come back within a month, and expanding a daily one to 2100 is slow. */
const nearDays = [31, 400];

/**
 * The occurrence nearest to `today`: the next one (today counts), or the last one when nothing is left. `only` picks among
 * occurrences changed on their own. `null` when every occurrence was cancelled or none is accepted.
 */
export function nearestOccurrence(
  series: OccurrenceFields & { rule: RepeatRule | null }, exceptions: readonly OccurrenceException[], today: string,
  only?: (occurrence: OccurrenceFields) => boolean,
): Occurrence | null {
  if (only) {
    const accepted = exceptions.flatMap((exception) => {
      if (exception.cancelled || !only(exception)) return [];
      return occurrenceOf(series, exceptions, exception.occurrenceDay) ?? [];
    }).sort((left, right) => left.day.localeCompare(right.day));
    return accepted.find(({ day }) => day >= today) ?? accepted.at(-1) ?? null;
  }
  const first = [series.day, ...exceptions.flatMap((item) => item.cancelled ? [] : [item.day])].sort()[0];
  const clip = (day: string) => day > repeatLimits.lastDay ? repeatLimits.lastDay : day;
  for (const days of [...nearDays, null]) {
    const [next] = expandSeries(series, exceptions, today, days === null ? repeatLimits.lastDay : clip(addDays(today, days)), 1);
    if (next) return next;
  }
  if (first >= today) return null;
  for (const days of [...nearDays, null]) {
    const from = days === null ? first : addDays(today, -days);
    const last = expandSeries(series, exceptions, from < first ? first : from, addDays(today, -1)).at(-1);
    if (last) return last;
    if (from <= first) return null;
  }
  return null;
}

/** The fields the form changed against the occurrence it showed, put on the series' own values. */
export function applyChanges(base: OccurrenceFields, shown: OccurrenceFields, edited: OccurrenceFields): Omit<OccurrenceFields, "day"> {
  const timesChanged = edited.startTime !== shown.startTime || edited.endTime !== shown.endTime;
  return {
    startTime: timesChanged ? edited.startTime : base.startTime,
    endTime: timesChanged ? edited.endTime : base.endTime,
    title: edited.title !== shown.title ? edited.title : base.title,
    location: edited.location !== shown.location ? edited.location : base.location,
    note: edited.note !== shown.note ? edited.note : base.note,
  };
}

/** The rule moved by `shift` days: a weekly rule's weekdays move along; other rules take their day from the start. */
export function shiftRule(rule: RepeatRule, shift: number): RepeatRule {
  if (rule.frequency !== "weekly" || !rule.weekdays) return rule;
  const moved = rule.weekdays.map((weekday) => ((((weekday - 1 + shift) % 7) + 7) % 7) + 1);
  return { ...rule, weekdays: [...new Set(moved)].sort((left, right) => left - right) };
}

/**
 * Exceptions of a series moved by `shift` days with its rule (only the weekdays following the day): they move along,
 * a changed occurrence on its own rule day moves too, one moved to another day stays there. Otherwise unchanged.
 */
export function shiftExceptions(
  before: RepeatRule | null, after: RepeatRule | null, shift: number, exceptions: readonly OccurrenceException[],
): OccurrenceException[] {
  if (shift === 0 || !before || !after || !sameRule(shiftRule(before, shift), after)) return [...exceptions];
  return exceptions.map((exception) => {
    const occurrenceDay = addDays(exception.occurrenceDay, shift);
    if (exception.cancelled) return { ...exception, occurrenceDay };
    return { ...exception, occurrenceDay, day: exception.day === exception.occurrenceDay ? occurrenceDay : exception.day };
  });
}

/**
 * Where a changed series starts. "Wszystkie": the series start, moved as far as the opened occurrence moved;
 * "To i następne": the opened occurrence's rule date, moved the same way. The form uses it for its hints too.
 */
export function changedStart(scope: "following" | "all", seriesStart: string, ruleDay: string, shift: number): string {
  return addDays(scope === "all" ? seriesStart : ruleDay, shift);
}

/**
 * Exceptions carried to a changed series: those still on one of its days stay (cancelled ones stay cancelled), and
 * fields a changed occurrence kept from the old series follow the new values (times as a pair, so they stay ordered).
 * Exceptions on days the new rule no longer has are dropped: changed ones lose their change, cancelled ones come back.
 */
export function carryExceptions(
  before: OccurrenceFields, after: OccurrenceFields & { rule: RepeatRule | null },
  exceptions: readonly OccurrenceException[],
): { kept: OccurrenceException[]; dropped: string[]; restored: string[] } {
  const kept: OccurrenceException[] = [];
  const dropped: string[] = [];
  const restored: string[] = [];
  const days = exceptions.map((exception) => exception.occurrenceDay).sort();
  // One expansion over the exceptions' span instead of one per exception (COUNT rules walk from the start).
  const valid = new Set(after.rule && days.length > 0 ? occurrencesBetween(after.day, after.rule, days[0], days[days.length - 1]) : []);
  for (const exception of exceptions) {
    if (!valid.has(exception.occurrenceDay)) {
      (exception.cancelled ? restored : dropped).push(exception.occurrenceDay);
      continue;
    }
    if (exception.cancelled) {
      kept.push(exception);
      continue;
    }
    const sameTimes = exception.startTime === before.startTime && exception.endTime === before.endTime;
    kept.push({
      ...exception,
      startTime: sameTimes ? after.startTime : exception.startTime,
      endTime: sameTimes ? after.endTime : exception.endTime,
      title: exception.title === before.title ? after.title : exception.title,
      location: exception.location === before.location ? after.location : exception.location,
      note: exception.note === before.note ? after.note : exception.note,
    });
  }
  return { kept, dropped: dropped.sort(), restored: restored.sort() };
}

/** What a confirmation was given for: the exact dates lost, so a different set needs a new confirmation. */
export function dropToken({ dropped, restored }: { dropped: readonly string[]; restored: readonly string[] }): string {
  return [...dropped.map((day) => `z${day}`), ...restored.map((day) => `u${day}`)].join(",");
}

/**
 * "To i następne" at the occurrence `at`: the old series' rule, ending the day before (`null` when `at` is the first
 * occurrence, so nothing is left before it), and the rule from `at` on, with only the remaining COUNT.
 */
export function splitRule(start: string, rule: RepeatRule, at: string): { head: RepeatRule | null; tail: RepeatRule } {
  if (at <= start) return { head: null, tail: rule };
  const head = { ...rule, until: addDays(at, -1), count: null };
  return { head, tail: rule.count === null ? rule : { ...rule, count: rule.count - occurrencesBefore(start, rule, at) } };
}

/**
 * The day after which a series has no occurrence (`calendar_events.repeat_end_day`), so the ICS feed can leave out
 * long-finished series in SQL. Exact for COUNT (its last occurrence, at most 2100-12-31), the UNTIL day, or
 * 2100-12-31 for an endless series. Never earlier than the real last occurrence; exceptions do not change it.
 */
export function ruleEndDay(start: string, rule: RepeatRule): string {
  if (rule.count !== null) {
    const days = occurrencesBetween(start, rule, start, repeatLimits.lastDay, rule.count);
    return days[days.length - 1] ?? start;
  }
  return rule.until !== null && rule.until < repeatLimits.lastDay ? rule.until : repeatLimits.lastDay;
}
