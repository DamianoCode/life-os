import { z } from "zod";

export const householdIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const title = z.string().trim().min(1, "Wpisz nazwę zadania.").max(160, "Nazwa może mieć do 160 znaków.");
const plannedFor = z.union([z.literal(""), z.iso.date("Wybierz prawidłowy dzień.")])
  .transform((value) => value || null);
const assignedUserId = z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Wybierz domownika.")])
  .transform((value) => value || null)
  .nullish();

export const newTaskSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("personal"), title, plannedFor }),
  z.strictObject({ scope: z.literal("household"), householdId: householdIdSchema, title, plannedFor, assignedUserId }),
]);

export const updateTaskSchema = z.strictObject({ id: z.uuid(), title, plannedFor: plannedFor.nullable(), assignedUserId });
export const deleteTaskSchema = z.strictObject({ id: z.uuid() });

export const taskStatusSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(["TODO", "DONE"]),
});

export type NewTask = z.output<typeof newTaskSchema>;
export type UpdateTask = z.output<typeof updateTaskSchema>;
export type DeleteTask = z.output<typeof deleteTaskSchema>;
export type TaskStatus = z.output<typeof taskStatusSchema>;
