import { z } from "zod";
import { householdIdSchema } from "../kitchen/validation";
import { calendarEventVisibilities } from "./types";

export const calendarEventIdSchema = z.uuid("Nieprawidłowy identyfikator wydarzenia.");
export const sharedEventRequiresHousehold = "Wydarzenie wspólne wymaga gospodarstwa.";

const daySchema = z.iso.date("Podaj poprawną datę.")
  .refine((day) => day >= "2000-01-01" && day <= "2100-12-31", "Data musi być w latach 2000–2100.");
const timeSchema = z.string("Podaj godzinę w formacie GG:MM.")
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM.")
  .nullish()
  .transform((value) => value ?? null);
const visibilitySchema = z.enum(calendarEventVisibilities, "Wybierz widoczność wydarzenia.");

const eventFields = {
  day: daySchema,
  startTime: timeSchema,
  endTime: timeSchema,
  title: z.string("Podaj tytuł.").trim().min(1, "Podaj tytuł.").max(120, "Tytuł może mieć najwyżej 120 znaków."),
  location: z.string("Podaj poprawne miejsce.").trim().max(120, "Miejsce może mieć najwyżej 120 znaków.")
    .nullish().transform((value) => value || null),
  note: z.string("Podaj poprawną notatkę.").trim().max(500, "Notatka może mieć najwyżej 500 znaków.")
    .nullish().transform((value) => value || null),
};

function isTimeOrderValid({ startTime, endTime }: { startTime: string | null; endTime: string | null }) {
  return endTime === null || (startTime !== null && endTime > startTime);
}

const timeOrderIssue = { path: ["endTime"], message: "Koniec musi być po początku." };

export const createCalendarEventSchema = z.strictObject({
  ...eventFields,
  householdId: householdIdSchema.optional(),
  visibility: visibilitySchema.optional(),
})
  .refine(isTimeOrderValid, timeOrderIssue)
  .refine(({ householdId, visibility }) => visibility !== "shared" || householdId !== undefined, {
    path: ["visibility"],
    message: sharedEventRequiresHousehold,
  })
  .transform(({ visibility, householdId, ...event }) => ({
    ...event,
    householdId,
    visibility: visibility ?? (householdId ? "shared" as const : "private" as const),
  }));

export const updateCalendarEventSchema = z.strictObject({
  ...eventFields,
  id: calendarEventIdSchema,
  visibility: visibilitySchema,
}).refine(isTimeOrderValid, timeOrderIssue);

export type CreateCalendarEventInput = Omit<z.input<typeof createCalendarEventSchema>, "householdId">;
export type UpdateCalendarEventInput = z.input<typeof updateCalendarEventSchema>;
