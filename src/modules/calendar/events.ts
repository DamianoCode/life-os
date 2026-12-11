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
  carryExceptions, expandSeries, maskToWeekdays, maxOccurrencesPerRange, occurrenceOf, ruleProblem, sameRule, splitRule,
  weekdaysToMask, type Occurrence, type OccurrenceException, type OccurrenceFields, type RepeatRule,
} from "./recurrence";
import type { CalendarItem } from "./types";

export class CalendarEventAccessError extends Error {
  constructor(message = "To wydarzenie jest już niedostępne.") {
    super(message);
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
export const repeatNotForSingle = "Powtarzanie zmienisz dla „To i następne” albo „Wszystkie wydarzenia”.";

function rethrowWriteError(error: unknown): never {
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

function ruleColumns(rule: RepeatRule | null) {
  return {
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
  const { repeat, ...event } = createCalendarEventSchema.parse({ ...input, householdId });
  return asUser(userId, async (tx) => {
    const [created] = await tx.insert(calendarEvents).values({ ...event, ...ruleColumns(repeat), ownerUserId: userId })
      .returning({ id: calendarEvents.id });
    return created;
  }).catch(rethrowWriteError);
}

async function lockSeries(tx: AppTransaction, id: string) {
  const [series] = await tx.select().from(calendarEvents).where(eq(calendarEvents.id, id)).for("update");
  if (!series) throw new CalendarEventAccessError();
  const exceptions = series.repeatFrequency === null ? [] : (await tx.select().from(calendarEventExceptions)
    .where(eq(calendarEventExceptions.eventId, id))).map(exceptionOf);
  return { series, rule: ruleOf(series), exceptions };
}

export type UpdateCalendarEventResult = { status: "saved"; dropped: number } | { status: "confirm"; drop: number };

/**
 * Saves an edit. A single event is simply updated. For an occurrence of a repeating event `scope` decides:
 * - `only`: an exception for that date (the rule and visibility cannot change here),
 * - `following`: the series ends the day before and a new one starts with the edited fields (the first occurrence
 *   means the whole series); a COUNT rule left as it was keeps only the remaining occurrences,
 * - `all`: the series changes; a moved day moves its start by as many days.
 * Changed occurrences that no longer fit a changed rule are dropped, but only once `confirmDrop` says so: until then
 * nothing is written and the result asks for confirmation. Everything happens in one transaction, with the series locked.
 */
export async function updateCalendarEvent(userId: string, input: UpdateCalendarEventInput): Promise<UpdateCalendarEventResult> {
  const { id, occurrence, scope, confirmDrop, visibility, repeat, ...fields } = updateCalendarEventSchema.parse(input);
  return asUser(userId, async (tx): Promise<UpdateCalendarEventResult> => {
    const { series, rule, exceptions } = await lockSeries(tx, id);
    if (visibility === "shared" && series.householdId === null) throw new CalendarEventAccessError(sharedEventRequiresHousehold);
    const now = new Date();

    if (!rule) {
      checkRuleStart(fields.day, repeat);
      await tx.update(calendarEvents).set({ ...fields, visibility, ...ruleColumns(repeat), updatedAt: now })
        .where(eq(calendarEvents.id, id));
      return { status: "saved", dropped: 0 };
    }

    const base = seriesOf(series);
    const at = occurrence ?? series.day;
    const current = occurrenceOf(base, exceptions, at);
    if (!current) throw new CalendarEventAccessError();
    const effective = scope === "following" && at === series.day ? "all" : scope;
    if (effective !== "all" && visibility !== series.visibility) throw new CalendarEventInputError(visibilityOnlyForSeries);

    if (effective === "only") {
      if (!sameRule(repeat, rule)) throw new CalendarEventInputError(repeatNotForSingle, "repeat");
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
      return { status: "saved", dropped: 0 };
    }

    // Moving the opened occurrence by N days moves the series (or the new one) by N days.
    const shift = dayNumber(fields.day) - dayNumber(current.day);
    if (effective === "all") {
      const start = addDays(series.day, shift);
      const after = { ...fields, day: start, rule: repeat };
      checkRuleStart(start, repeat);
      const { kept, dropped } = carryExceptions(base, after, exceptions);
      if (dropped > 0 && !confirmDrop) return { status: "confirm", drop: dropped };
      await tx.update(calendarEvents).set({ ...fields, day: start, visibility, ...ruleColumns(repeat), updatedAt: now })
        .where(eq(calendarEvents.id, id));
      await replaceExceptions(tx, id, kept);
      return { status: "saved", dropped };
    }

    // "To i następne": the old series keeps the days before `at`, a new series takes over from there.
    const start = addDays(at, shift);
    checkRuleStart(start, repeat);
    const later = exceptions.filter((exception) => exception.occurrenceDay >= at);
    const { tail } = splitRule(series.day, rule, at);
    const nextRule = repeat && rule.count !== null && repeat.count === rule.count ? { ...repeat, count: tail.count } : repeat;
    const { kept, dropped } = carryExceptions(base, { ...fields, day: start, rule: nextRule }, later);
    if (dropped > 0 && !confirmDrop) return { status: "confirm", drop: dropped };
    await tx.update(calendarEvents).set({ ...headColumns(series.day, rule, at), updatedAt: now })
      .where(eq(calendarEvents.id, id));
    await tx.delete(calendarEventExceptions).where(and(
      eq(calendarEventExceptions.eventId, id), gte(calendarEventExceptions.occurrenceDay, at)));
    const [created] = await tx.insert(calendarEvents).values({
      ...fields, day: start, ...ruleColumns(nextRule), householdId: series.householdId, ownerUserId: userId, visibility: series.visibility,
    }).returning({ id: calendarEvents.id });
    await replaceExceptions(tx, created.id, kept);
    return { status: "saved", dropped };
  }).catch(rethrowWriteError);
}

/** The old series of "To i następne": it ends the day before `at`. */
function headColumns(start: string, rule: RepeatRule, at: string) {
  const { head } = splitRule(start, rule, at);
  if (!head) throw new RangeError("The first occurrence has no series before it.");
  return { repeatUntil: head.until, repeatCount: head.count };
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
  const { id, occurrence, scope } = deleteCalendarEventSchema.parse(typeof input === "string" ? { id: input } : input);
  await asUser(userId, async (tx) => {
    const { series, rule, exceptions } = await lockSeries(tx, id);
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
      return;
    }
    await tx.update(calendarEvents).set({ ...headColumns(series.day, rule, at), updatedAt: new Date() })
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
  });
}

/** Events shown from `from` to `to`: single events and the occurrences of repeating ones, expanded here. */
export async function listEventCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string,
): Promise<EventCalendarItem[]> {
  validateCalendarRange(from, to);
  const personal = and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId));
  const shared = householdId
    ? and(eq(calendarEvents.visibility, "shared"), eq(calendarEvents.householdId, householdId))
    : undefined;
  const movedIn = sql`${calendarEvents.id} in (select ${calendarEventExceptions.eventId} from ${calendarEventExceptions}
    where not ${calendarEventExceptions.cancelled} and ${calendarEventExceptions.day} between ${from} and ${to})`;
  const inRange = or(
    and(isNull(calendarEvents.repeatFrequency), between(calendarEvents.day, from, to)),
    and(isNotNull(calendarEvents.repeatFrequency), lte(calendarEvents.day, to),
      or(isNull(calendarEvents.repeatUntil), gte(calendarEvents.repeatUntil, from))),
    and(isNotNull(calendarEvents.repeatFrequency), movedIn),
  );

  const { rows, exceptions } = await asUser(userId, async (tx) => {
    const rows = await tx.select().from(calendarEvents).where(and(or(personal, shared), inRange));
    const repeating = rows.filter((row) => row.repeatFrequency !== null).map((row) => row.id);
    const exceptions = repeating.length === 0 ? [] : await tx.select().from(calendarEventExceptions).where(and(
      inArray(calendarEventExceptions.eventId, repeating),
      or(between(calendarEventExceptions.occurrenceDay, from, to), between(calendarEventExceptions.day, from, to)),
    ));
    return { rows, exceptions };
  });

  const items: EventCalendarItem[] = [];
  for (const row of rows) {
    const left = maxOccurrencesPerRange - items.length;
    if (left <= 0) break;
    const rule = ruleOf(row);
    const own = exceptions.filter((exception) => exception.eventId === row.id).map(exceptionOf);
    const occurrences = rule
      ? expandSeries(seriesOf(row), own, from, to, left)
      : [{ ...fieldsOf(row), occurrence: row.day, changed: false }];
    for (const shown of occurrences) items.push(eventItem(row, shown, rule ? shown.occurrence : null, householdId));
  }
  return sortCalendarItems(items);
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
