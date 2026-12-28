/**
 * Arranging calendar items for display: per-day buckets in a fixed order, the month-cell overflow rule,
 * the kind filter from the URL and the expense total label. Pure; no database, no React.
 */
import { formatAmount } from "../budget/plan";
import { mealSlots } from "../meal-plan/vocabulary";
import { calendarKinds, type CalendarItem, type CalendarKind } from "./types";

/**
 * Rank of an item inside its day, lowest first:
 * 0 timed events, 1 all-day events, 2 open tasks, 3 bills to pay, 4 forecasts of repeating tasks,
 * 5 done tasks, 6 paid bills, 7 meals, 8 expiry, 9 expenses.
 */
function dayRank(item: CalendarItem): number {
  switch (item.kind) {
    case "event": return item.time === null ? 1 : 0;
    case "task": return item.done ? 5 : item.forecast ? 4 : 2;
    case "bill": return item.paid ? 6 : 3;
    case "meal": return 7;
    case "expiry": return 8;
    case "expenses": return 9;
  }
}

/** A stable key for an item: occurrences of a repeating event or task share the id, so their date is added. */
export function calendarItemKey(item: CalendarItem): string {
  if (item.kind === "task" && item.forecast) return `task:${item.id}:${item.date}`;
  return item.kind === "event" && item.occurrence ? `event:${item.id}:${item.occurrence}` : `${item.kind}:${item.id}`;
}

const byTitle = (left: CalendarItem, right: CalendarItem) => left.title.localeCompare(right.title, "pl");

/** Order between two items of the same rank; 0 keeps input order (the sort is stable). */
function withinRank(left: CalendarItem, right: CalendarItem): number {
  if (left.kind === "event" && right.kind === "event") {
    if (left.time !== null && right.time !== null) {
      return left.time.localeCompare(right.time)
        || (left.endTime ?? "").localeCompare(right.endTime ?? "")
        || byTitle(left, right);
    }
    return byTitle(left, right);
  }
  if (left.kind === "task" && right.kind === "task") {
    if (left.time === right.time) return 0;
    return left.time === null ? 1 : right.time === null ? -1 : left.time.localeCompare(right.time);
  }
  if (left.kind === "meal" && right.kind === "meal") return mealSlots.indexOf(left.slot) - mealSlots.indexOf(right.slot);
  if ((left.kind === "expiry" && right.kind === "expiry") || (left.kind === "bill" && right.kind === "bill")) return byTitle(left, right);
  return 0;
}

/** Sorts one day's items into display order (see `dayRank`); tasks with a time go first, the others keep their input order within open/done. */
export function sortDayItems(items: readonly CalendarItem[]): CalendarItem[] {
  return [...items].sort(compareDayItems);
}

function compareDayItems(left: CalendarItem, right: CalendarItem): number {
  return dayRank(left) - dayRank(right) || withinRank(left, right);
}

export function sortCalendarItems<T extends CalendarItem>(items: readonly T[]): T[] {
  return [...items].sort((left, right) => left.date.localeCompare(right.date) || compareDayItems(left, right));
}

/**
 * Buckets items by day: one entry per day in `days` (in that order, empty days included), each sorted
 * with `sortDayItems`. Items on days outside `days` are dropped.
 */
export function groupByDay(items: readonly CalendarItem[], days: readonly string[]): Map<string, CalendarItem[]> {
  const buckets = new Map<string, CalendarItem[]>(days.map((day) => [day, []]));
  for (const item of items) buckets.get(item.date)?.push(item);
  for (const [day, dayItems] of buckets) buckets.set(day, sortDayItems(dayItems));
  return buckets;
}

/**
 * What a month cell shows. Up to `limit` items fit as they are. With more, the cell shows the first
 * `limit − 1` items and a "+N" row for the rest, so it never grows past `limit` rows
 * (5 items, limit 3 → 2 shown, more = 3).
 */
export function visibleForCell(items: readonly CalendarItem[], limit = 3): { shown: CalendarItem[]; more: number } {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`Expected a positive whole limit, got ${limit}`);
  if (items.length <= limit) return { shown: [...items], more: 0 };
  return { shown: items.slice(0, limit - 1), more: items.length - (limit - 1) };
}

/**
 * A short preview of a stretch of days: the first `limit` items in display order, grouped by day
 * (only days with items, in date order), and how many items did not fit. A day is never left without rows,
 * because the cap is taken over items in day order.
 */
export function previewByDay(items: readonly CalendarItem[], limit: number): {
  days: { date: string; items: CalendarItem[] }[];
  more: number;
} {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`Expected a positive whole limit, got ${limit}`);
  const sorted = sortCalendarItems(items);
  const days: { date: string; items: CalendarItem[] }[] = [];
  for (const item of sorted.slice(0, limit)) {
    const last = days[days.length - 1];
    if (last?.date === item.date) last.items.push(item);
    else days.push({ date: item.date, items: [item] });
  }
  return { days, more: Math.max(0, sorted.length - limit) };
}

/** Items whose kind is in `kinds`, in input order. */
export function filterKinds(items: readonly CalendarItem[], kinds: ReadonlySet<CalendarKind>): CalendarItem[] {
  return items.filter((item) => kinds.has(item.kind));
}

const isCalendarKind = (value: string): value is CalendarKind => (calendarKinds as readonly string[]).includes(value);

/**
 * A `?rodzaje=` value: a comma list of kinds ("event,task"). Unknown entries are ignored; a missing,
 * empty or all-unknown value means every kind. A repeated parameter (string array) uses its first value.
 */
export function parseKindsParam(value: unknown): Set<CalendarKind> {
  const raw = Array.isArray(value) ? value[0] : value;
  const kinds = new Set(
    typeof raw === "string" ? raw.split(",").map((entry) => entry.trim()).filter(isCalendarKind) : [],
  );
  return kinds.size > 0 ? kinds : new Set(calendarKinds);
}

/** Polish currency label for an expense day total given in minor units as a string ("18450" → "184,50 zł"). */
export function formatExpenseTotal(totalMinor: string): string {
  return formatAmount(BigInt(totalMinor));
}
