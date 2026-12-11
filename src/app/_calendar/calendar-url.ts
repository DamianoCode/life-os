import { addDays, parseIsoDay } from "../../lib/iso-day";
import type { CalendarView } from "../../modules/calendar/grid";
import { calendarKinds, type CalendarKind } from "../../modules/calendar/types";

/** The agenda shows this many days from its first day. */
export const agendaDays = 14;

/**
 * Everything the calendar keeps in its address, so links, reloads and the back button land on the same screen.
 * `view: null` is the default screen: the month on wide screens and the agenda on phones.
 */
export type CalendarLocation = {
  householdId?: string;
  view: CalendarView | null;
  /** "YYYY-MM", the month view's month. */
  month: string;
  /** "YYYY-MM-DD": the week view's day (any day of the week) and the agenda's first day. */
  anchor: string;
  /** `null` = all kinds, never touched (the remembered filter may still apply). */
  kinds: CalendarKind[] | null;
  /** "YYYY-MM-DD": the day whose panel is open. */
  panel?: string;
  /** Inside the open panel: `"nowe"` (the add form) or an event id (that event's edit form). Ignored without `panel`. */
  event?: string;
  /** With `event` of a repeating event: the rule date of the occurrence opened. Ignored without `event`. */
  occurrence?: string;
};

/** `?wydarzenie=` for the add form. */
export const newEventParam = "nowe";

/** The `rodzaje=` value for every kind, once the filter has been touched (keeps it from being restored over). */
export const allKindsParam = "wszystkie";

/** A `?dzien=`-style value: a real ISO day in 2000–2100, otherwise `null`. */
export function parseDayParam(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  try {
    parseIsoDay(raw);
  } catch {
    return null;
  }
  return raw >= "2000-01-01" && raw <= "2100-12-31" ? raw : null;
}

/** `rodzaje=` for a set of kinds, in the fixed kind order. */
export function kindsParam(kinds: readonly CalendarKind[]): string {
  return kinds.length === calendarKinds.length ? allKindsParam : calendarKinds.filter((kind) => kinds.includes(kind)).join(",");
}

/** The kinds after switching `kind` on or off; switching off the last one is refused (returns `null`). */
export function toggleKind(active: readonly CalendarKind[], kind: CalendarKind): CalendarKind[] | null {
  if (!active.includes(kind)) return calendarKinds.filter((item) => item === kind || active.includes(item));
  const next = active.filter((item) => item !== kind);
  return next.length > 0 ? next : null;
}

/** The address of a calendar screen; parameters equal to their defaults are left out. */
export function calendarHref(location: CalendarLocation, today: string): string {
  const params = new URLSearchParams();
  if (location.householdId) params.set("dom", location.householdId);
  if (location.view) params.set("widok", location.view);
  if (location.view === "miesiac" || location.view === null) {
    if (location.month !== today.slice(0, 7)) params.set("miesiac", location.month);
  } else if (location.anchor !== today) {
    params.set("dzien", location.anchor);
  }
  if (location.kinds) params.set("rodzaje", kindsParam(location.kinds));
  if (location.panel) {
    params.set("panel", location.panel);
    if (location.event) {
      params.set("wydarzenie", location.event);
      if (location.occurrence) params.set("wystapienie", location.occurrence);
    }
  }
  const search = params.toString();
  return search ? `/kalendarz?${search}` : "/kalendarz";
}

/** "2026-12" + 1 → "2027-01". */
export function shiftMonth(month: string, by: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const index = year * 12 + (monthNumber - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Where week and agenda start when coming from a month: today inside the current month, otherwise its first day. */
export function anchorForMonth(month: string, today: string): string {
  return today.startsWith(month) ? today : `${month}-01`;
}

/** The previous or next period of a view: a month, a week or a whole agenda window. */
export function stepLocation(location: CalendarLocation, view: CalendarView, by: -1 | 1): CalendarLocation {
  if (view === "miesiac") return { ...location, view, month: shiftMonth(location.month, by), panel: undefined };
  const anchor = addDays(location.anchor, by * (view === "tydzien" ? 7 : agendaDays));
  return { ...location, view, anchor, month: anchor.slice(0, 7), panel: undefined };
}

/** The calendar loads at most this many days per call (see `validateCalendarRange`). */
const maxRangeDays = 42;

/**
 * The fewest day ranges covering all `ranges` with no more than 42 days each: ranges are merged while the union
 * still fits, so the usual screen (one month grid, or a grid and the agenda inside it) is a single load.
 */
export function coveringRanges(ranges: readonly { from: string; to: string }[]): { from: string; to: string }[] {
  const sorted = [...ranges].sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to));
  const merged: { from: string; to: string }[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.to <= last.to) continue;
    if (last && range.to <= addDays(last.from, maxRangeDays - 1)) last.to = range.to;
    else merged.push({ ...range });
  }
  return merged;
}
