import { and, between, DrizzleQueryError, eq, or } from "drizzle-orm";
import { DatabaseError } from "pg";
import { calendarEvents } from "../../db/calendar-schema";
import { asUser } from "../../db/database";
import {
  calendarEventIdSchema, createCalendarEventSchema, sharedEventRequiresHousehold, updateCalendarEventSchema,
  type CreateCalendarEventInput, type UpdateCalendarEventInput,
} from "./event-validation";
import { sortCalendarItems } from "./group";
import { validateCalendarRange } from "./range";
import type { CalendarItem } from "./types";

export class CalendarEventAccessError extends Error {
  constructor(message = "To wydarzenie jest już niedostępne.") {
    super(message);
  }
}

export type CalendarEvent = typeof calendarEvents.$inferSelect;
type EventCalendarItem = Extract<CalendarItem, { kind: "event" }>;

function rethrowWriteError(error: unknown): never {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (cause instanceof DatabaseError && cause.code === "42501") throw new CalendarEventAccessError();
  throw error;
}

function toCalendarTime(time: string | null): string | null {
  return time === null ? null : time.slice(0, 5);
}

export async function createCalendarEvent(
  userId: string, householdId: string | undefined, input: CreateCalendarEventInput,
): Promise<{ id: string }> {
  const event = createCalendarEventSchema.parse({ ...input, householdId });
  return asUser(userId, async (tx) => {
    const [created] = await tx.insert(calendarEvents).values({ ...event, ownerUserId: userId })
      .returning({ id: calendarEvents.id });
    return created;
  }).catch(rethrowWriteError);
}

export async function updateCalendarEvent(userId: string, input: UpdateCalendarEventInput): Promise<void> {
  const { id, ...event } = updateCalendarEventSchema.parse(input);
  await asUser(userId, async (tx) => {
    if (event.visibility === "shared") {
      const [current] = await tx.select({ householdId: calendarEvents.householdId }).from(calendarEvents)
        .where(eq(calendarEvents.id, id));
      if (current?.householdId === null) throw new CalendarEventAccessError(sharedEventRequiresHousehold);
    }

    const result = await tx.update(calendarEvents).set({ ...event, updatedAt: new Date() })
      .where(eq(calendarEvents.id, id));
    if (result.rowCount !== 1) throw new CalendarEventAccessError();
  }).catch(rethrowWriteError);
}

export async function deleteCalendarEvent(userId: string, id: string): Promise<void> {
  const eventId = calendarEventIdSchema.parse(id);
  await asUser(userId, async (tx) => {
    const result = await tx.delete(calendarEvents).where(eq(calendarEvents.id, eventId));
    if (result.rowCount !== 1) throw new CalendarEventAccessError();
  });
}

export async function getCalendarEvent(userId: string, id: string): Promise<CalendarEvent | null> {
  const eventId = calendarEventIdSchema.safeParse(id);
  if (!eventId.success) return null;

  const [event] = await asUser(userId, (tx) => tx.select().from(calendarEvents)
    .where(eq(calendarEvents.id, eventId.data)));
  if (!event) return null;
  return { ...event, startTime: toCalendarTime(event.startTime), endTime: toCalendarTime(event.endTime) };
}

export async function listEventCalendarItems(
  userId: string, householdId: string | undefined, from: string, to: string,
): Promise<EventCalendarItem[]> {
  validateCalendarRange(from, to);
  const personal = and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, userId));
  const shared = householdId
    ? and(eq(calendarEvents.visibility, "shared"), eq(calendarEvents.householdId, householdId))
    : undefined;
  const rows = await asUser(userId, (tx) => tx.select({
    id: calendarEvents.id, day: calendarEvents.day, title: calendarEvents.title,
    startTime: calendarEvents.startTime, endTime: calendarEvents.endTime,
    location: calendarEvents.location, visibility: calendarEvents.visibility,
  }).from(calendarEvents).where(and(between(calendarEvents.day, from, to), or(personal, shared))));

  return sortCalendarItems(rows.map((event): EventCalendarItem => {
    const params = new URLSearchParams();
    if (householdId) params.set("dom", householdId);
    params.set("panel", event.day);
    params.set("wydarzenie", event.id);
    return {
      kind: "event", id: event.id, date: event.day, title: event.title,
      time: toCalendarTime(event.startTime), endTime: toCalendarTime(event.endTime),
      location: event.location, private: event.visibility === "private", href: `/kalendarz?${params}`,
    };
  }));
}
