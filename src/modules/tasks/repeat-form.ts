/** The repeat fields of the task forms (`TaskRepeatFields`): reading them, their errors and what was sent. */
import type { ZodError } from "zod";
import { repeatInput, submittedValues, type EventField, type SubmittedEventValues } from "../calendar/event-form";
import { isoWeekday } from "../calendar/recurrence";

export type TaskRepeatField = Extract<EventField, `repeat${string}`> | "completionInterval";
export type TaskRepeatErrors = Partial<Record<TaskRepeatField, string>>;

/** The task form as sent (text as typed), so a page rendered without JavaScript shows a refused form again. */
export type SubmittedTaskValues = {
  title: string; plannedFor: string; scope: string; assignedUserId: string;
  repeatMode: string; completionInterval: string; completionFrequency: string; calendar: SubmittedEventValues;
};

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.slice(0, 1000) : "";
};

export function submittedTask(form: FormData): SubmittedTaskValues {
  return {
    title: text(form, "title"), plannedFor: text(form, "plannedFor"), scope: text(form, "scope"),
    assignedUserId: text(form, "assignedUserId"), repeatMode: text(form, "repeatMode"),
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
