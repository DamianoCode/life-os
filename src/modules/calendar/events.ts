import { and, between, DrizzleQueryError, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { calendarEventExceptions, calendarEvents } from "../../db/calendar-schema";
import { asUser, type AppTransaction } from "../../db/database";
import { addDays, parseIsoDay } from "../../lib/iso-day";
import type { EventField } from "./event-form";
import {
  calendarEventIdSchema, createCalendarEventSchema, deleteCalendarEventSchema, repeatMessages,
  sharedEventRequiresHousehold, updateCalendarEventSchema,
  type CreateCalendarEventInput, type DeleteCalendarEventInput, type UpdateCalendarEventInput,
} from "./event-validation";
import { sortCalendarItems } from "./group";
import { validateCalendarRange } from "./range";
import {
  applyChanges, carryExceptions, changedStart, dropToken, expandSeries, maskToWeekdays, maxOccurrencesPerRange, occurrenceOf,
  repeatLimits, ruleEndDay, ruleProblem, sameRule, shiftExceptions, splitRule,
  nearestOccurrence, weekdaysToMask, type Occurrence, type OccurrenceException, type OccurrenceFields, type RepeatRule,
} from "./recurrence";
import { defaultReminder } from "../notifications/reminder";
import type { CalendarItem } from "./types";

export class CalendarEventAccessError extends Error {
  constructor(message = "To wydarzenie jest już niedostępne.") {
    super(message);
  }
}

export const seriesChanged = "Seria zmieniła się w międzyczasie. Otwórz wydarzenie ponownie, żeby zobaczyć zmiany, i zapisz jeszcze raz.";

/** The form was opened on an older revision: someone saved the event (or one of its occurrences) meanwhile. */
export class CalendarEventConflictError extends Error {
  constructor() {
    super(seriesChanged);
  }
}

/** A change the form can fix: shown at `field`, or above the form without one. */
export class CalendarEventInputError extends Error {
  constructor(message: string, readonly field?: EventField) {
    super(message);
  }
}

type EventRow = typeof calendarEvents.$inferSelect;
type ExceptionRow = typeof calendarEventExceptions.$inferSelect;
export type CalendarEvent = EventRow & {
  rule: RepeatRule | null;
  /** The occurrence opened (repeating events only); its fields may differ from the series'. */
  occurrence: Occurrence | null;
  /** How many single occurrences of the series were changed or deleted. */
  exceptionCount: number;
};
type EventCalendarItem = Extract<CalendarItem, { kind: "event" }>;

export const visibilityOnlyForSeries = "Widoczność zmienisz tylko dla wszystkich wydarzeń serii.";
export const reminderNotForSingle = "Przypomnienie zmienisz dla „To i następne” albo „Wszystkie wydarzenia”.";
export const repeatNotForSingle = "Powtarzanie zmienisz dla „To i następne” albo „Wszystkie wydarzenia”.";

export function rethrowWriteError(error: unknown): never {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (cause instanceof DatabaseError && cause.code === "42501") throw new CalendarEventAccessError();
  throw error;
}

function toCalendarTime(time: string | null): string | null {
  return time === null ? null : time.slice(0, 5);
}

function ruleOf(row: EventRow): RepeatRule | null {
  if (row.repeatFrequency === null) return null;
  return {
    frequency: row.repeatFrequency,
    interval: row.repeatInterval,
    weekdays: row.repeatWeekdays === null ? null : maskToWeekdays(row.repeatWeekdays),
    monthlyMode: row.repeatMonthly,
    until: row.repeatUntil,
    count: row.repeatCount,
  };
}

/** The rule's columns for a series starting on `day`, with the day its last occurrence can fall on. */
function ruleColumns(day: string, rule: RepeatRule | null) {
  return {
    repeatEndDay: rule ? ruleEndDay(day, rule) : null,
    repeatFrequency: rule?.frequency ?? null,
    repeatInterval: rule?.interval ?? 1,
    repeatWeekdays: rule?.weekdays ? weekdaysToMask(rule.weekdays) : null,
    repeatMonthly: rule?.monthlyMode ?? null,
    repeatUntil: rule?.until ?? null,
    repeatCount: rule?.count ?? null,
  };
}

function fieldsOf(row: { day: string | null; startTime: string | null; endTime: string | null; title: string | null; location: string | null; note: string | null }): OccurrenceFields {
  return {
    day: row.day ?? "", startTime: toCalendarTime(row.startTime), endTime: toCalendarTime(row.endTime),
    title: row.title ?? "", location: row.location, note: row.note,
  };
}

function seriesOf(row: EventRow) {
  return { ...fieldsOf(row), rule: ruleOf(row) };
}

function exceptionOf(row: ExceptionRow): OccurrenceException {
  return row.cancelled
    ? { occurrenceDay: row.occurrenceDay, cancelled: true }
    : { occurrenceDay: row.occurrenceDay, cancelled: false, ...fieldsOf(row) };
}

function exceptionValues(eventId: string, exception: OccurrenceException) {
  const empty = { day: null, startTime: null, endTime: null, title: null, location: null, note: null };
  const { occurrenceDay, cancelled, ...fields } = exception.cancelled ? { ...exception, ...empty } : exception;
  return { eventId, occurrenceDay, cancelled, ...fields };
}

/** The columns an existing exception may change (the role may update only these). */
function overridable({ eventId: _eventId, occurrenceDay: _occurrenceDay, ...fields }: ReturnType<typeof exceptionValues>) {
  return fields;
}

function checkRuleStart(day: string, rule: RepeatRule | null) {
  if (!rule) return;
  const problem = ruleProblem(day, rule);
  if (problem === "weekday") throw new CalendarEventInputError(repeatMessages.startWeekday, "repeatWeekdays");
  if (problem === "last_weekday") throw new CalendarEventInputError(repeatMessages.lastWeekday, "repeatMonthly");
  if (problem === "until") throw new CalendarEventInputError(repeatMessages.until, "repeatUntil");
}

const dayNumber = (day: string) => parseIsoDay(day).getTime() / 86_400_000;

export async function createCalendarEvent(
  userId: string, householdId: string | undefined, input: CreateCalendarEventInput,
): Promise<{ id: string }> {
  return asUser(userId, (tx) => createCalendarEventInTx(tx, userId, householdId, input)).catch(rethrowWriteError);
}

/** `createCalendarEvent` inside the caller's transaction (which set the user); its caller passes failures through `rethrowWriteError`. */
export async function createCalendarEventInTx(
  tx: AppTransaction, userId: string, householdId: string | undefined, input: CreateCalendarEventInput,
): Promise<{ id: string }> {
  const { repeat, reminder, ...event } = createCalendarEventSchema.parse({ ...input, householdId });
  const [created] = await tx.insert(calendarEvents).values({ ...event, ...ruleColumns(event.day, repeat), reminderMinutes: reminder, ownerUserId: userId })
    .returning({ id: calendarEvents.id });
  return created;
}

/** Locks the series (every change of it or its exceptions goes through here) and checks the form's revision. */
async function lockSeries(tx: AppTransaction, id: string, revision?: number) {
  const [series] = await tx.select().from(calendarEvents).where(eq(calendarEvents.id, id)).for("update");
  if (!series) throw new CalendarEventAccessError();
  if (revision !== undefined && revision !== series.revision) throw new CalendarEventConflictError();
  const exceptions = series.repeatFrequency === null ? [] : (await tx.select().from(calendarEventExceptions)
    .where(eq(calendarEventExceptions.eventId, id))).map(exceptionOf);
  return { series, rule: ruleOf(series), exceptions };
}

export type UpdateCalendarEventResult =
  /** `day`: where the opened occurrence is now (the day to go back to). */
  | { status: "saved"; day: string; dropped: number; restored: number }
  /** Nothing written: these changed occurrences would lose their change and these deleted dates would come back. */
  | { status: "confirm"; dropped: number; restored: number; token: string };

const bump = { revision: sql`${calendarEvents.revision} + 1` };

function checkDayRange(day: string) {
  if (day < "2000-01-01" || day > repeatLimits.lastDay) throw new CalendarEventInputError("Data musi być w latach 2000–2100.", "day");
}

/**
 * Saves an edit. A single event is simply updated. For an occurrence of a repeating event `scope` decides:
 * - `only`: an exception for that date (the rule, the reminder and visibility cannot change here),
 * - `following`: the series ends the day before and a new one starts from the opened occurrence (the first occurrence
 *   means the whole series); a COUNT rule left as it was keeps only the remaining occurrences,
 * - `all`: the series changes; moving the opened occurrence by N days moves the series by N days.
 * For `following` and `all` only the fields changed against the opened occurrence reach the series, and the opened
 * occurrence becomes a plain one again (its own exception goes). With the rule only moved along, exceptions move too.
 * Exceptions that no longer fit are dropped only with `confirmDrop` naming exactly those dates; otherwise nothing is
 * written and the result asks. A `revision` other than the series' current one (another save came in between) is
 * refused. Everything happens in one transaction, with the series locked.
 */
export async function updateCalendarEvent(userId: string, input: UpdateCalendarEventInput): Promise<UpdateCalendarEventResult> {
  const { id, occurrence, scope, confirmDrop, revision, visibility, repeat, reminder, ...fields } = updateCalendarEventSchema.parse(input);
  return asUser(userId, async (tx): Promise<UpdateCalendarEventResult> => {
    const { series, rule, exceptions } = await lockSeries(tx, id, revision);
    if (visibility === "shared" && series.householdId === null) throw new CalendarEventAccessError(sharedEventRequiresHousehold);
    const now = new Date();
    const reminderMinutes = reminder ?? series.reminderMinutes;

    if (!rule) {
      checkRuleStart(fields.day, repeat);
      await tx.update(calendarEvents).set({ ...fields, visibility, reminderMinutes, ...ruleColumns(fields.day, repeat), ...bump, updatedAt: now })
        .where(eq(calendarEvents.id, id));
      return { status: "saved", day: fields.day, dropped: 0, restored: 0 };
    }

    const base = seriesOf(series);
    const at = occurrence ?? series.day;
    const current = occurrenceOf(base, exceptions, at);
    if (!current) throw new CalendarEventAccessError();
    const effective = scope === "following" && at === series.day ? "all" : scope;
    if (effective !== "all" && visibility !== series.visibility) throw new CalendarEventInputError(visibilityOnlyForSeries);

    if (effective === "only") {
      if (!sameRule(repeat, rule)) throw new CalendarEventInputError(repeatNotForSingle, "repeat");
      if (reminder !== undefined && reminder !== (series.reminderMinutes ?? defaultReminder.event)) {
        throw new CalendarEventInputError(reminderNotForSingle, "reminder");
      }
      const same = fields.day === at && fields.startTime === base.startTime && fields.endTime === base.endTime
        && fields.title === base.title && fields.location === base.location && fields.note === base.note;
      if (same) {
        await tx.delete(calendarEventExceptions).where(and(
          eq(calendarEventExceptions.eventId, id), eq(calendarEventExceptions.occurrenceDay, at)));
      } else {
        const values = exceptionValues(id, { occurrenceDay: at, cancelled: false, ...fields });
        await tx.insert(calendarEventExceptions).values(values).onConflictDoUpdate({
          target: [calendarEventExceptions.eventId, calendarEventExceptions.occurrenceDay],
          set: { ...overridable(values), updatedAt: now },
        });
      }
      await tx.update(calendarEvents).set({ ...bump, updatedAt: now }).where(eq(calendarEvents.id, id));
      return { status: "saved", day: fields.day, dropped: 0, restored: 0 };
    }

    // Moving the opened occurrence by N days moves the series (or the new one) by N days, counted from its rule date.
    const shift = dayNumber(fields.day) - dayNumber(current.day);
    const start = changedStart(effective, series.day, at, shift);
    checkDayRange(start);
    checkRuleStart(start, repeat);
    const changed = { ...applyChanges(base, current, fields), day: start };
    const savedDay = addDays(at, shift);
    // The opened occurrence takes the new values: its own exception does not carry over.
    const others = exceptions.filter((exception) => exception.occurrenceDay !== at);

    if (effective === "all") {
      const moved = shiftExceptions(rule, repeat, shift, others);
      const carried = carryExceptions(base, { ...changed, rule: repeat }, moved);
      const token = dropToken(carried);
      if (token !== "" && confirmDrop !== token) return { status: "confirm", dropped: carried.dropped.length, restored: carried.restored.length, token };
      await tx.update(calendarEvents).set({ ...changed, visibility, reminderMinutes, ...ruleColumns(changed.day, repeat), ...bump, updatedAt: now })
        .where(eq(calendarEvents.id, id));
      await replaceExceptions(tx, id, carried.kept);
      return { status: "saved", day: savedDay, dropped: carried.dropped.length, restored: carried.restored.length };
    }

    // "To i następne": the old series keeps the days before `at`, a new series takes over from there.
    const { tail } = splitRule(series.day, rule, at);
    const nextRule = repeat && rule.count !== null && repeat.count === rule.count ? { ...repeat, count: tail.count } : repeat;
    const moved = shiftExceptions(tail, nextRule, shift, others.filter((exception) => exception.occurrenceDay >= at));
    const carried = carryExceptions(base, { ...changed, rule: nextRule }, moved);
    const token = dropToken(carried);
    if (token !== "" && confirmDrop !== token) return { status: "confirm", dropped: carried.dropped.length, restored: carried.restored.length, token };
    await tx.update(calendarEvents).set({ ...headColumns(series.day, rule, at), ...bump, updatedAt: now })
      .where(eq(calendarEvents.id, id));
    await tx.delete(calendarEventExceptions).where(and(
      eq(calendarEventExceptions.eventId, id), gte(calendarEventExceptions.occurrenceDay, at)));
    const [created] = await tx.insert(calendarEvents).values({
      ...changed, ...ruleColumns(changed.day, nextRule), householdId: series.householdId, ownerUserId: userId, visibility: series.visibility,
      reminderMinutes,
    }).returning({ id: calendarEvents.id });
    await replaceExceptions(tx, created.id, carried.kept);
    return { status: "saved", day: savedDay, dropped: carried.dropped.length, restored: carried.restored.length };
  }).catch(rethrowWriteError);
}

/** The old series of "To i następne": it ends the day before `at`. */
function headColumns(start: string, rule: RepeatRule, at: string) {
  const { head } = splitRule(start, rule, at);
  if (!head) throw new RangeError("The first occurrence has no series before it.");
  return { repeatUntil: head.until, repeatCount: head.count, repeatEndDay: ruleEndDay(start, head) };
}

async function replaceExceptions(tx: AppTransaction, eventId: string, exceptions: readonly OccurrenceException[]) {
  await tx.delete(calendarEventExceptions).where(eq(calendarEventExceptions.eventId, eventId));
  if (exceptions.length > 0) {
    await tx.insert(calendarEventExceptions).values(exceptions.map((exception) => exceptionValues(eventId, exception)));
  }
}

/**
 * Deletes a single event, or for an occurrence of a repeating one: only that date (an exception),
 * that date and the following ones (the series ends the day before; from the first occurrence, the whole series)
 * or the whole series. Accepts a bare id for "the whole event".
 */
export async function deleteCalendarEvent(userId: string, input: string | DeleteCalendarEventInput): Promise<void> {
  const { id, occurrence, scope, revision } = deleteCalendarEventSchema.parse(typeof input === "string" ? { id: input } : input);
  await asUser(userId, async (tx) => {
    const { series, rule, exceptions } = await lockSeries(tx, id, revision);
    const at = occurrence ?? series.day;
    if (rule && scope !== "all" && !occurrenceOf(seriesOf(series), exceptions, at)) throw new CalendarEventAccessError();
    if (!rule || scope === "all" || (scope === "following" && at === series.day)) {
      const result = await tx.delete(calendarEvents).where(eq(calendarEvents.id, id));
      if (result.rowCount !== 1) throw new CalendarEventAccessError();
      return;
    }
    if (scope === "only") {
      const values = exceptionValues(id, { occurrenceDay: at, cancelled: true });
      await tx.insert(calendarEventExceptions).values(values).onConflictDoUpdate({
        target: [calendarEventExceptions.eventId, calendarEventExceptions.occurrenceDay],
        set: { ...overridable(values), updatedAt: new Date() },
      });
      await tx.update(calendarEvents).set({ ...bump, updatedAt: new Date() }).where(eq(calendarEvents.id, id));
      return;
    }
    await tx.update(calendarEvents).set({ ...headColumns(series.day, rule, at), ...bump, updatedAt: new Date() })
      .where(eq(calendarEvents.id, id));
    await tx.delete(calendarEventExceptions).where(and(
      eq(calendarEventExceptions.eventId, id), gte(calendarEventExceptions.occurrenceDay, at)));
  }).catch(rethrowWriteError);
}

/**
 * An event as stored, with times as "HH:MM". For a repeating event `occurrence` (its rule date, the series start
 * when absent) picks the occurrence shown; `null` when the event is gone or that occurrence is not (or no longer) there.
 */
export async function getCalendarEvent(userId: string, id: string, occurrence?: string): Promise<CalendarEvent | null> {
  const eventId = calendarEventIdSchema.safeParse(id);
  if (!eventId.success) return null;

  return asUser(userId, async (tx) => {
    const [row] = await tx.select().from(calendarEvents).where(eq(calendarEvents.id, eventId.data));
    if (!row) return null;
    const event = { ...row, startTime: toCalendarTime(row.startTime), endTime: toCalendarTime(row.endTime) };
    const rule = ruleOf(row);
    if (!rule) return { ...event, rule, occurrence: null, exceptionCount: 0 };
    const exceptions = (await tx.select().from(calendarEventExceptions)
      .where(eq(calendarEventExceptions.eventId, row.id))).map(exceptionOf);
    const shown = occurrenceOf(seriesOf(row), exceptions, occurrence ?? row.day);
    return shown ? { ...event, rule, occurrence: shown, exceptionCount: exceptions.length } : null;
  }, snapshot);
}

/** The series and its exceptions are read in one snapshot, so a save in between never mixes old and new rows. */
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

/** Events shown from `from` to `to`: single events and the occurrences of repeating ones, expanded here. */
export async function listEventCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string,
): Promise<EventCalendarItem[]> {
  return (await loadEventCalendarItems(userId, householdId, from, to)).items;
}

/**
 * Like `listEventCalendarItems`, and whether the range had more than `maxOccurrencesPerRange` entries: everything is
 * expanded and sorted in calendar order first, so the cut keeps the earliest ones.
 */
export async function loadEventCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string,
): Promise<{ items: EventCalendarItem[]; truncated: boolean }> {
  const personal = and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId));
  const shared = householdId
    ? and(eq(calendarEvents.visibility, "shared"), eq(calendarEvents.householdId, householdId))
    : undefined;
  const items = (await readOccurrences(userId, or(personal, shared), from, to))
    .map(({ row, shown }) => eventItem(row, shown, row.repeatFrequency === null ? null : shown.occurrence, householdId));
  const sorted = sortCalendarItems(items);
  return { items: sorted.slice(0, maxOccurrencesPerRange), truncated: sorted.length > maxOccurrencesPerRange };
}

/**
 * For search results: where each of the events stands nearest to `today`, still to come before already past. In the
 * caller's transaction (which set the user). `accepts` narrows a repeating event to occurrences changed on their own.
 */
export async function findNearestOccurrences(
  tx: AppTransaction, ids: readonly string[], today: string, accepts: (event: { id: string } & OccurrenceFields) => boolean,
): Promise<Map<string, Occurrence & { rule: RepeatRule | null; seriesDay: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.select().from(calendarEvents).where(inArray(calendarEvents.id, [...ids]));
  const exceptions = Map.groupBy(await tx.select().from(calendarEventExceptions).where(inArray(calendarEventExceptions.eventId, [...ids])), ({ eventId }) => eventId);
  return new Map(rows.flatMap((row) => {
    const series = seriesOf(row);
    const changes = (exceptions.get(row.id) ?? []).map(exceptionOf);
    // Only a changed occurrence has what is looked for: that one, not the series' next.
    const only = accepts({ id: row.id, ...series }) ? undefined : (shown: OccurrenceFields) => accepts({ id: row.id, ...shown });
    const shown = nearestOccurrence(series, changes, today, only);
    return shown ? [[row.id, { ...shown, rule: series.rule, seriesDay: row.day }]] : [];
  }));
}

export type EventNotice = Pick<Occurrence, "day" | "startTime" | "endTime" | "title" | "location"> & {
  id: string; householdId: string | null;
  /** The rule date of a repeating event's occurrence, `null` for a single event. */
  occurrence: string | null;
  reminderMinutes: number | null; scheduledAt: Date | null;
};

/** What notifications read about events, as the person they are for: their private ones and the shared ones of every household of theirs. */
export async function listEventNotices(userId: string, from: string, to: string): Promise<EventNotice[]> {
  const mine = or(eq(calendarEvents.visibility, "shared"), and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId)));
  const later = (left: Date | null, right: Date | null) => left && right ? (left > right ? left : right) : left ?? right;
  return (await readOccurrences(userId, mine, from, to)).map(({ row, shown, exceptionScheduledAt }) => ({
    id: row.id, householdId: row.visibility === "shared" ? row.householdId : null,
    day: shown.day, startTime: shown.startTime, endTime: shown.endTime, title: shown.title, location: shown.location,
    occurrence: row.repeatFrequency === null ? null : shown.occurrence,
    reminderMinutes: row.reminderMinutes, scheduledAt: later(row.scheduledAt, exceptionScheduledAt),
  }));
}

/** Occurrences of the events `which` allows between two days, single events included. RLS decides about each event as well. */
async function readOccurrences(userId: string, which: ReturnType<typeof or>, from: string, to: string) {
  validateCalendarRange(from, to);
  const movedIn = sql`${calendarEvents.id} in (select ${calendarEventExceptions.eventId} from ${calendarEventExceptions}
    where not ${calendarEventExceptions.cancelled} and ${calendarEventExceptions.day} between ${from} and ${to})`;
  const inRange = or(
    and(isNull(calendarEvents.repeatFrequency), between(calendarEvents.day, from, to)),
    and(isNotNull(calendarEvents.repeatFrequency), lte(calendarEvents.day, to),
      or(isNull(calendarEvents.repeatUntil), gte(calendarEvents.repeatUntil, from))),
    and(isNotNull(calendarEvents.repeatFrequency), movedIn),
  );

  const { rows, exceptions } = await asUser(userId, async (tx) => {
    const rows = await tx.select().from(calendarEvents).where(and(which, inRange)).orderBy(calendarEvents.id);
    const repeating = rows.filter((row) => row.repeatFrequency !== null).map((row) => row.id);
    const exceptions = repeating.length === 0 ? [] : await tx.select().from(calendarEventExceptions).where(and(
      inArray(calendarEventExceptions.eventId, repeating),
      or(between(calendarEventExceptions.occurrenceDay, from, to), between(calendarEventExceptions.day, from, to)),
    ));
    return { rows, exceptions };
  }, snapshot);

  const byEvent = new Map<string, ExceptionRow[]>();
  for (const exception of exceptions) byEvent.set(exception.eventId, [...byEvent.get(exception.eventId) ?? [], exception]);
  return rows.flatMap((row) => {
    const changes = byEvent.get(row.id) ?? [];
    const occurrences: Occurrence[] = ruleOf(row)
      ? expandSeries(seriesOf(row), changes.map(exceptionOf), from, to, maxOccurrencesPerRange + 1)
      : [{ ...fieldsOf(row), occurrence: row.day, changed: false }];
    return occurrences.map((shown) => ({
      row, shown,
      exceptionScheduledAt: shown.changed ? changes.find(({ occurrenceDay }) => occurrenceDay === shown.occurrence)?.scheduledAt ?? null : null,
    }));
  });
}

function eventItem(row: EventRow, shown: OccurrenceFields, occurrence: string | null, householdId: string | undefined): EventCalendarItem {
  const params = new URLSearchParams();
  if (householdId) params.set("dom", householdId);
  params.set("panel", shown.day);
  params.set("wydarzenie", row.id);
  if (occurrence) params.set("wystapienie", occurrence);
  return {
    kind: "event", id: row.id, date: shown.day, title: shown.title, time: shown.startTime, endTime: shown.endTime,
    location: shown.location, private: row.visibility === "private", occurrence, href: `/kalendarz?${params}`,
  };
}
