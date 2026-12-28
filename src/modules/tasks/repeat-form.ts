/** The task forms: reading the people and the repeat (`TaskRepeatFields`), the errors and what was sent. */
import type { ZodError } from "zod";
import { repeatInput, submittedValues, type EventField, type SubmittedEventValues } from "../calendar/event-form";
import { isoWeekday } from "../calendar/recurrence";
import { takeTurns } from "./rotation";

export type TaskRepeatField = Extract<EventField, `repeat${string}`> | "completionInterval";
export type TaskRepeatErrors = Partial<Record<TaskRepeatField, string>>;

/** The task form as sent (text as typed), so a page rendered without JavaScript shows a refused form again. */
export type SubmittedTaskValues = {
  title: string; plannedFor: string; plannedTime: string; reminder: string; note: string; steps: string; scope: string;
  assignedUserId: string; turns: string[];
  /** The note the form was opened with, so a second try still notices someone else's change. */
  seenNote: string | null;
  repeatMode: string; completionInterval: string; completionFrequency: string; calendar: SubmittedEventValues;
};

const text = (form: FormData, name: string, max = 1000) => {
  const value = form.get(name);
  return typeof value === "string" ? value.slice(0, max) : "";
};
const turnsOf = (form: FormData) => form.getAll("turns").filter((value) => typeof value === "string").slice(0, 50);

export function submittedTask(form: FormData): SubmittedTaskValues {
  return {
    title: text(form, "title"), plannedFor: text(form, "plannedFor"), plannedTime: text(form, "plannedTime"), reminder: text(form, "reminder", 10),
    note: text(form, "note", 5000), steps: text(form, "steps", 20_000), scope: text(form, "scope"),
    assignedUserId: text(form, "assignedUserId"), turns: turnsOf(form),
    seenNote: form.has("seenNote") ? text(form, "seenNote", 5000) : null, repeatMode: text(form, "repeatMode"),
    completionInterval: text(form, "completionInterval"), completionFrequency: text(form, "completionFrequency"),
    calendar: submittedValues(form),
  };
}

/**
 * The repeat for the schemas: `undefined` when the form has no repeat fields (the quick form, a completed task). All
 * fields are always sent (CSS shows the chosen ones), so only those of the chosen kind are read. A weekly rule without
 * a weekday takes the one of the task's day.
 */
export function taskRepeatInput(form: FormData, today: string) {
  if (!form.has("repeatMode")) return undefined;
  const mode = form.get("repeatMode");
  if (mode === "") return null;
  if (mode === "completion") {
    const interval = text(form, "completionInterval").trim();
    return { mode, frequency: form.get("completionFrequency"), interval: /^\d+$/.test(interval) ? Number(interval) : Number.NaN };
  }
  const rule = repeatInput(form);
  const day = text(form, "plannedFor") || today;
  if (rule?.weekdays?.length === 0 && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day))) {
    try {
      rule.weekdays = [isoWeekday(day)];
    } catch {
      // Not a real day (30 February): the day's own error is reported.
    }
  }
  return { mode, rule };
}

/** "Osoba": a person, nobody or "Na zmianę" with the people ticked, in the order of the page. */
export function taskPeopleInput(form: FormData) {
  const chosen = form.get("assignedUserId") ?? undefined;
  return chosen === takeTurns ? { turns: turnsOf(form) } : { assignedUserId: chosen };
}

const detailFields = new Set<PropertyKey>(["plannedTime", "reminder", "note", "steps", "turns"]);

/** The message of the first refused time, note, step or turn. */
export const taskDetailsError = (error: ZodError) => error.issues.find(({ path }) => detailFields.has(path[0]))?.message;

const ruleFields: Record<string, TaskRepeatField> = {
  frequency: "repeat", interval: "repeatInterval", weekdays: "repeatWeekdays", monthlyMode: "repeatMonthly",
  until: "repeatUntil", count: "repeatCount",
};

export function taskRepeatErrors(error: ZodError): TaskRepeatErrors | undefined {
  const errors: TaskRepeatErrors = {};
  for (const { path, message } of error.issues) {
    if (path[0] !== "repeat") continue;
    const field = path[1] === "rule" ? ruleFields[String(path[2])] ?? "repeat" : "completionInterval";
    errors[field] ??= message;
  }
  return Object.keys(errors).length > 0 ? errors : undefined;
}
