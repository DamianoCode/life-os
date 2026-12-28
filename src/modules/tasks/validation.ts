import { z } from "zod";
import { repeatRuleSchema } from "../calendar/event-validation";
import { repeatLimits } from "../calendar/recurrence";
import { reminderMessage, reminderMinutes } from "../notifications/reminder";
import { normalizeNote, parseSteps, taskLimits } from "./details";
import { completionFrequencies } from "./repeat";

export const householdIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const title = z.string().trim().min(1, "Wpisz nazwę zadania.").max(160, "Nazwa może mieć do 160 znaków.");
const plannedFor = z.union([z.literal(""), z.iso.date("Wybierz prawidłowy dzień.")])
  .transform((value) => value || null);
const assignedUserId = z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Wybierz domownika.")])
  .transform((value) => value || null)
  .nullish();

/** Local time, no time zone; only with a day (`TaskTimeError`). */
const plannedTime = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM.")])
  .transform((value) => value || null)
  .nullable().optional();
/** Minutes before the time; left out: not being changed (or the default of a new task). */
const reminder = z.number(reminderMessage).refine((minutes) => reminderMinutes.includes(minutes), reminderMessage).optional();
const note = z.string().transform(normalizeNote).nullable()
  .refine((value) => value === null || value.length <= taskLimits.note, `Notatka może mieć do ${taskLimits.note} znaków.`).optional();
const stepTitle = z.string().trim().min(1, "Wpisz nazwę podpunktu.")
  .max(taskLimits.stepTitle, `Podpunkt może mieć do ${taskLimits.stepTitle} znaków.`);
const steps = z.string().max(20_000, "Ten tekst jest za długi.").transform(parseSteps)
  .pipe(z.array(stepTitle).max(taskLimits.steps, `Zadanie może mieć do ${taskLimits.steps} podpunktów.`));
/** "Na zmianę": the people in order, the one whose turn is now first. Replaces `assignedUserId`. */
const turns = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Wybierz domownika.")).max(50).optional();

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
  z.strictObject({ scope: z.literal("personal"), title, plannedFor, plannedTime, reminder, note, steps: steps.optional(), repeat }),
  z.strictObject({
    scope: z.literal("household"), householdId: householdIdSchema, title, plannedFor, plannedTime, reminder, note, steps: steps.optional(),
    assignedUserId, turns, repeat,
  }),
]);

export const updateTaskSchema = z.strictObject({
  id: z.uuid(), title, plannedFor: plannedFor.nullable(), plannedTime, reminder, note, assignedUserId, turns, repeat,
  /** What the form was opened with: the repeat (`repeatToken`), the person or the turns (`whoToken`) and the other fields. */
  seenRepeat: z.string().max(100).optional(),
  seenWho: z.string().max(10_000).optional(),
  seenTitle: z.string().max(1000).optional(),
  seenDay,
  seenTime: plannedTime,
  seenReminder: z.number().int().optional(),
  seenNote: z.string().transform(normalizeNote).nullable().optional(),
  /** Count the calendar rule anew from `plannedFor`, although its fields stay as they were. */
  restart: z.boolean().optional(),
});
export const deleteTaskSchema = z.strictObject({ id: z.uuid(), scope: z.enum(["series"]).optional(), seenDay });
export const skipTaskSchema = z.strictObject({ id: z.uuid(), seenDay });

/** One decision about an open task, from what the person saw: its day (`null` = none) and its person. */
export const moveTaskSchema = z.strictObject({ id: z.uuid(), day: z.iso.date("Wybierz prawidłowy dzień."), seenDay: z.iso.date().nullable() });
export const handOverTaskSchema = z.strictObject({
  id: z.uuid(), person: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Wybierz domownika."), seenPerson: z.string().max(128).nullable(),
});

export const newStepsSchema = z.strictObject({
  taskId: z.uuid(), steps: steps.refine((titles) => titles.length > 0, "Wpisz nazwę podpunktu."),
});
export const taskStepOps = ["done", "todo", "rename", "up", "down", "delete"] as const;
/** `title` and `seenTitle` count for the operations of the edit view: rename, up and down. */
export const changeStepSchema = z.strictObject({
  taskId: z.uuid(), id: z.uuid(), op: z.enum(taskStepOps), title: stepTitle.optional(), seenTitle: z.string().max(1000).optional(),
});

export const taskStatusSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(["TODO", "DONE"]),
});

export type NewTask = z.output<typeof newTaskSchema>;
export type UpdateTask = z.output<typeof updateTaskSchema>;
export type DeleteTask = z.output<typeof deleteTaskSchema>;
export type SkipTask = z.output<typeof skipTaskSchema>;
export type MoveTask = z.output<typeof moveTaskSchema>;
export type HandOverTask = z.output<typeof handOverTaskSchema>;
export type NewSteps = z.output<typeof newStepsSchema>;
export type ChangeStep = z.output<typeof changeStepSchema>;
export type TaskStatus = z.output<typeof taskStatusSchema>;
