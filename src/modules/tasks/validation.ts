import { z } from "zod";
import { repeatRuleSchema } from "../calendar/event-validation";
import { repeatLimits } from "../calendar/recurrence";
import { completionFrequencies } from "./repeat";

export const householdIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const title = z.string().trim().min(1, "Wpisz nazwę zadania.").max(160, "Nazwa może mieć do 160 znaków.");
const plannedFor = z.union([z.literal(""), z.iso.date("Wybierz prawidłowy dzień.")])
  .transform((value) => value || null);
const assignedUserId = z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Wybierz domownika.")])
  .transform((value) => value || null)
  .nullish();

const completionInterval = `Podaj odstęp od 1 do ${repeatLimits.maxInterval}.`;
export const taskRepeatSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("calendar"), rule: repeatRuleSchema }),
  z.strictObject({
    mode: z.literal("completion"),
    frequency: z.enum(completionFrequencies, "Wybierz dni, tygodnie albo miesiące."),
    interval: z.number(completionInterval).int(completionInterval).min(1, completionInterval).max(repeatLimits.maxInterval, completionInterval),
  }),
], "Wybierz, jak zadanie się powtarza.");
/** Left out: the repeat is not being changed. `null`: the task does not repeat. */
const repeat = taskRepeatSchema.nullable().optional();
const seenDay = plannedFor.nullable().optional();

export const newTaskSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("personal"), title, plannedFor, repeat }),
  z.strictObject({ scope: z.literal("household"), householdId: householdIdSchema, title, plannedFor, assignedUserId, repeat }),
]);

export const updateTaskSchema = z.strictObject({
  id: z.uuid(), title, plannedFor: plannedFor.nullable(), assignedUserId, repeat,
  /** The repeat (`repeatToken`) and the day the form was opened with. */
  seenRepeat: z.string().max(100).optional(),
  seenDay,
  /** Count the calendar rule anew from `plannedFor`, although its fields stay as they were. */
  restart: z.boolean().optional(),
});
export const deleteTaskSchema = z.strictObject({ id: z.uuid(), scope: z.enum(["series"]).optional() });
export const skipTaskSchema = z.strictObject({ id: z.uuid(), seenDay });

export const taskStatusSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(["TODO", "DONE"]),
});

export type NewTask = z.output<typeof newTaskSchema>;
export type UpdateTask = z.output<typeof updateTaskSchema>;
export type DeleteTask = z.output<typeof deleteTaskSchema>;
export type SkipTask = z.output<typeof skipTaskSchema>;
export type TaskStatus = z.output<typeof taskStatusSchema>;
