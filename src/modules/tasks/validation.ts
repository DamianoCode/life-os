import { z } from "zod";

export const householdIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const title = z.string().trim().min(1, "Wpisz nazwę zadania.").max(160, "Nazwa może mieć do 160 znaków.");
const plannedFor = z.union([z.literal(""), z.iso.date("Wybierz prawidłowy dzień.")])
  .transform((value) => value || null);

export const newTaskSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("personal"), title, plannedFor }),
  z.strictObject({ scope: z.literal("household"), householdId: householdIdSchema, title, plannedFor }),
]);

export const taskStatusSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(["TODO", "DONE"]),
});

export type NewTask = z.output<typeof newTaskSchema>;
export type TaskStatus = z.output<typeof taskStatusSchema>;
