import type { ZodError } from "zod";
import { reminderField } from "../notifications/reminder";
import {
  createCalendarEventSchema, deleteCalendarEventSchema, updateCalendarEventSchema,
} from "./event-validation";

const fields = [
  "title", "day", "startTime", "endTime", "reminder", "location", "note",
  "repeat", "repeatInterval", "repeatWeekdays", "repeatMonthly", "repeatUntil", "repeatCount",
] as const;
export type EventField = (typeof fields)[number];

export type CalendarEventFormState = {
  error?: string;
  notice?: string;
  fieldErrors?: Partial<Record<EventField, string>>;
  eventId?: string;
  /**
   * The save would drop changed occurrences or bring deleted dates back: nothing was written, the form asks to confirm
   * and sends `token` with the next save (a different set of dates asks again).
   */
  confirm?: { dropped: number; restored: number; token: string };
  /** The series changed since the form was opened: nothing was written. */
  conflict?: boolean;
  /** What was sent, when the save did not go through: a page rendered without JavaScript shows it again. */
  values?: SubmittedEventValues;
};

/** The form's fields as sent (text as typed), to fill the form again after a refused save. */
export type SubmittedEventValues = {
  title: string; day: string; startTime: string; endTime: string; reminder: string; location: string; note: string; visibility: string;
  scope: string; repeat: string; repeatInterval: string; repeatWeekdays: string[]; repeatMonthly: string;
  repeatEnd: string; repeatUntil: string; repeatCount: string;
};

export function submittedValues(form: FormData): SubmittedEventValues {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.slice(0, 1000) : "";
  };
  return {
    title: text("title"), day: text("day"), startTime: text("startTime"), endTime: text("endTime"), reminder: text("reminder"), location: text("location"),
    note: text("note"), visibility: text("visibility"), scope: text("scope"), repeat: text("repeat"),
    repeatInterval: text("repeatInterval"),
    repeatWeekdays: form.getAll("repeatWeekdays").filter((value): value is string => typeof value === "string").slice(0, 7),
    repeatMonthly: text("repeatMonthly"), repeatEnd: text("repeatEnd"), repeatUntil: text("repeatUntil"), repeatCount: text("repeatCount"),
  };
}

/** Where an issue inside the repeat rule shows in the form. */
const repeatFields: Record<string, EventField> = {
  frequency: "repeat", interval: "repeatInterval", weekdays: "repeatWeekdays", monthlyMode: "repeatMonthly",
  until: "repeatUntil", count: "repeatCount",
};

function isEventField(value: unknown): value is EventField {
  return fields.some((field) => field === value);
}

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

/** A number field: blank is absent, text that is not a whole number fails validation as NaN. */
function numberField(value: FormDataEntryValue | null) {
  const raw = blankToNull(value);
  if (raw === null || typeof raw !== "string") return raw ?? undefined;
  return /^\s*\d+\s*$/.test(raw) ? Number(raw) : Number.NaN;
}

/**
 * The repeat rule from the form. Every repeat field is always in the form (CSS shows the ones for the chosen
 * frequency, also without JavaScript), so only those of the chosen frequency and ending are read.
 */
export function repeatInput(form: FormData) {
  const frequency = blankToNull(form.get("repeat"));
  if (frequency === null) return null;
  const end = form.get("repeatEnd");
  return {
    frequency,
    interval: numberField(form.get("repeatInterval")),
    weekdays: frequency === "weekly" ? form.getAll("repeatWeekdays").map((value) => numberField(value)) : undefined,
    monthlyMode: frequency === "monthly" ? blankToNull(form.get("repeatMonthly")) : undefined,
    until: end === "until" ? blankToNull(form.get("repeatUntil")) ?? "" : undefined,
    count: end === "count" ? numberField(form.get("repeatCount")) ?? Number.NaN : undefined,
  };
}

function eventFields(form: FormData) {
  return {
    day: form.get("day"),
    startTime: blankToNull(form.get("startTime")),
    endTime: blankToNull(form.get("endTime")),
    title: form.get("title"),
    location: blankToNull(form.get("location")),
    note: blankToNull(form.get("note")),
    reminder: reminderField(form),
    repeat: repeatInput(form),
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
    occurrence: blankToNull(form.get("occurrence")),
    scope: blankToNull(form.get("scope")),
    revision: numberField(form.get("revision")),
    confirmDrop: typeof form.get("confirmDrop") === "string" ? form.get("confirmDrop") : undefined,
  });
}

export function parseDeleteCalendarEventForm(form: FormData) {
  return deleteCalendarEventSchema.safeParse({
    id: form.get("id"),
    occurrence: blankToNull(form.get("occurrence")),
    scope: blankToNull(form.get("scope")),
    revision: numberField(form.get("revision")),
  });
}

/** The form field an issue path points at, if any. */
export function eventFieldOf(path: readonly PropertyKey[]): EventField | undefined {
  const [first, second] = path;
  if (first === "repeat") return typeof second === "string" ? repeatFields[second] ?? "repeat" : "repeat";
  return isEventField(first) ? first : undefined;
}

export function calendarEventFormErrors(error: ZodError): CalendarEventFormState {
  const fieldErrors: NonNullable<CalendarEventFormState["fieldErrors"]> = {};
  let message: string | undefined;
  for (const issue of error.issues) {
    const field = eventFieldOf(issue.path);
    if (field) fieldErrors[field] ??= issue.message;
    else if (issue.path[0] === "householdId") message ??= "Nieprawidłowe gospodarstwo.";
    else message ??= issue.message;
  }
  return {
    error: message ?? "Sprawdź dane wydarzenia.",
    fieldErrors,
  };
}

/** The calendar parameters kept when going back to a day; the event ones are dropped. */
const calendarParams = ["dom", "widok", "miesiac", "dzien", "rodzaje"] as const;

/**
 * The day panel to land on after a save that replaced the occurrence opened ("To i następne", "Wszystkie"): the
 * calendar address the form came from (only its view parameters, so it can never lead elsewhere) with `panel=day`.
 */
export function savedDayHref(calendarBase: FormDataEntryValue | null, day: string): string {
  const params = new URLSearchParams();
  if (typeof calendarBase === "string") {
    try {
      const url = new URL(calendarBase, "http://life-os.invalid");
      if (url.origin === "http://life-os.invalid" && url.pathname === "/kalendarz") {
        for (const name of calendarParams) {
          const value = url.searchParams.get(name);
          if (value !== null) params.set(name, value);
        }
      }
    } catch {
      // Not an address: the plain calendar.
    }
  }
  params.set("panel", day);
  return `/kalendarz?${params}`;
}

function plural(count: number, one: string, few: string, many: string) {
  const units = count % 10;
  const tens = count % 100;
  return count === 1 ? one : units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

/** The confirmation before a save drops changed occurrences or brings deleted dates back. */
export function dropNotice(dropped: number, restored = 0): string {
  const parts = [
    dropped > 0 && `cofnie zmiany ${dropped} ${plural(dropped, "pojedynczego wydarzenia", "pojedynczych wydarzeń", "pojedynczych wydarzeń")}`,
    restored > 0 && `przywróci ${restored} ${plural(restored, "usuniętą datę", "usunięte daty", "usuniętych dat")}`,
  ].filter(Boolean);
  return `Ta zmiana ${parts.join(" i ")} z tej serii, bo nie pasują do nowego powtarzania albo dnia. Zaznacz potwierdzenie i zapisz jeszcze raz.`;
}
