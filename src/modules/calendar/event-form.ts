import type { ZodError } from "zod";
import { calendarEventIdSchema, createCalendarEventSchema, updateCalendarEventSchema } from "./event-validation";

const fields = ["title", "day", "startTime", "endTime", "location", "note"] as const;
type EventField = (typeof fields)[number];

export type CalendarEventFormState = {
  error?: string;
  notice?: string;
  fieldErrors?: Partial<Record<EventField, string>>;
  eventId?: string;
};

function isEventField(value: unknown): value is EventField {
  return fields.some((field) => field === value);
}

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function eventFields(form: FormData) {
  return {
    day: form.get("day"),
    startTime: blankToNull(form.get("startTime")),
    endTime: blankToNull(form.get("endTime")),
    title: form.get("title"),
    location: blankToNull(form.get("location")),
    note: blankToNull(form.get("note")),
  };
}

export function parseCreateCalendarEventForm(form: FormData) {
  return createCalendarEventSchema.safeParse({
    ...eventFields(form),
    householdId: blankToNull(form.get("householdId")) ?? undefined,
    visibility: form.get("visibility") ?? undefined,
  });
}

export function parseUpdateCalendarEventForm(form: FormData) {
  return updateCalendarEventSchema.safeParse({
    ...eventFields(form),
    id: form.get("id"),
    visibility: form.get("visibility"),
  });
}

export function parseCalendarEventId(form: FormData) {
  return calendarEventIdSchema.safeParse(form.get("id"));
}

export function calendarEventFormErrors(error: ZodError): CalendarEventFormState {
  const fieldErrors: NonNullable<CalendarEventFormState["fieldErrors"]> = {};
  let message: string | undefined;
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (isEventField(field)) fieldErrors[field] ??= issue.message;
    else if (field === "householdId") message ??= "Nieprawidłowe gospodarstwo.";
    else message ??= issue.message;
  }
  return {
    error: message ?? "Sprawdź dane wydarzenia.",
    fieldErrors,
  };
}
