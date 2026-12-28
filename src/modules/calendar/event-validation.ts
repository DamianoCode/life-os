import { z } from "zod";
import { householdIdSchema } from "../kitchen/validation";
import { reminderMessage, reminderMinutes } from "../notifications/reminder";
import {
  monthlyModes, repeatFrequencies, repeatLimits, ruleProblem, type RepeatRule,
} from "./recurrence";
import { calendarEventVisibilities } from "./types";

export const calendarEventIdSchema = z.uuid("Nieprawidłowy identyfikator wydarzenia.");
export const sharedEventRequiresHousehold = "Wydarzenie wspólne wymaga gospodarstwa.";

const daySchema = z.iso.date("Podaj poprawną datę.")
  .refine((day) => day >= "2000-01-01" && day <= repeatLimits.lastDay, "Data musi być w latach 2000–2100.");
const timeSchema = z.string("Podaj godzinę w formacie GG:MM.")
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM.")
  .nullish()
  .transform((value) => value ?? null);
const visibilitySchema = z.enum(calendarEventVisibilities, "Wybierz widoczność wydarzenia.");

/** Which occurrences a change of a repeating event touches ("Tylko to wydarzenie", "To i następne", "Wszystkie"). */
export const calendarEventScopes = ["only", "following", "all"] as const;
export type CalendarEventScope = (typeof calendarEventScopes)[number];
const revisionSchema = z.number().int().min(1).optional();
const scopeSchema = z.enum(calendarEventScopes, "Wybierz, które wydarzenia zmienić.");

export const repeatMessages = {
  interval: `Podaj odstęp od 1 do ${repeatLimits.maxInterval}.`,
  weekdays: "Wybierz co najmniej jeden dzień tygodnia.",
  startWeekday: "Zaznacz też dzień tygodnia, w którym wydarzenie się zaczyna.",
  monthly: "Wybierz, którego dnia miesiąca.",
  lastWeekday: "„Ostatni” pasuje tylko do dnia z ostatniego tygodnia miesiąca.",
  until: "Koniec powtarzania nie może być przed dniem wydarzenia.",
  count: `Podaj liczbę powtórzeń od 1 do ${repeatLimits.maxCount}.`,
  end: "Wybierz jeden koniec: datę albo liczbę powtórzeń.",
} as const;

const wholeNumber = (message: string, max: number) => z.number(message).int(message).min(1, message).max(max, message);

/** A repeat rule as the domain takes it; fields that do not belong to the frequency are dropped. */
export const repeatRuleSchema = z.strictObject({
  frequency: z.enum(repeatFrequencies, "Wybierz, jak często wydarzenie się powtarza."),
  interval: wholeNumber(repeatMessages.interval, repeatLimits.maxInterval).default(1),
  weekdays: z.array(z.number().int().min(1).max(7), repeatMessages.weekdays).nullish(),
  monthlyMode: z.enum(monthlyModes, repeatMessages.monthly).nullish(),
  until: daySchema.nullish(),
  count: wholeNumber(repeatMessages.count, repeatLimits.maxCount).nullish(),
}).superRefine((rule, context) => {
  if (rule.frequency === "weekly" && (rule.weekdays ?? []).length === 0) {
    context.addIssue({ code: "custom", path: ["weekdays"], message: repeatMessages.weekdays });
  }
  if (rule.frequency === "monthly" && !rule.monthlyMode) {
    context.addIssue({ code: "custom", path: ["monthlyMode"], message: repeatMessages.monthly });
  }
  if (rule.until && rule.count) context.addIssue({ code: "custom", path: ["count"], message: repeatMessages.end });
}).transform((rule): RepeatRule => ({
  frequency: rule.frequency,
  interval: rule.interval,
  weekdays: rule.frequency === "weekly" ? [...new Set(rule.weekdays)].sort((left, right) => left - right) : null,
  monthlyMode: rule.frequency === "monthly" ? rule.monthlyMode ?? null : null,
  until: rule.until ?? null,
  count: rule.count ?? null,
}));

const eventFields = {
  day: daySchema,
  startTime: timeSchema,
  endTime: timeSchema,
  title: z.string("Podaj tytuł.").trim().min(1, "Podaj tytuł.").max(120, "Tytuł może mieć najwyżej 120 znaków."),
  location: z.string("Podaj poprawne miejsce.").trim().max(120, "Miejsce może mieć najwyżej 120 znaków.")
    .nullish().transform((value) => value || null),
  note: z.string("Podaj poprawną notatkę.").trim().max(500, "Notatka może mieć najwyżej 500 znaków.")
    .nullish().transform((value) => value || null),
  /** Minutes before the start, for every occurrence; left out: as it is, or the default of a new event. */
  reminder: z.number(reminderMessage).refine((minutes) => reminderMinutes.includes(minutes), reminderMessage).optional(),
  repeat: repeatRuleSchema.nullish().transform((rule) => rule ?? null),
};

function isTimeOrderValid({ startTime, endTime }: { startTime: string | null; endTime: string | null }) {
  return endTime === null || (startTime !== null && endTime > startTime);
}

const timeOrderIssue = { path: ["endTime"], message: "Koniec musi być po początku." };

/** The rule must start on its own first occurrence: see `ruleProblem`. */
function checkRuleStart({ day, repeat }: { day: string; repeat: RepeatRule | null }, context: z.RefinementCtx) {
  // Rules about the day only once the day itself is valid (its own issue is already reported).
  if (!repeat || !daySchema.safeParse(day).success) return;
  const problem = ruleProblem(day, repeat);
  if (problem === "weekday") context.addIssue({ code: "custom", path: ["repeat", "weekdays"], message: repeatMessages.startWeekday });
  if (problem === "last_weekday") context.addIssue({ code: "custom", path: ["repeat", "monthlyMode"], message: repeatMessages.lastWeekday });
  if (problem === "until") context.addIssue({ code: "custom", path: ["repeat", "until"], message: repeatMessages.until });
}

export const createCalendarEventSchema = z.strictObject({
  ...eventFields,
  householdId: householdIdSchema.optional(),
  visibility: visibilitySchema.optional(),
})
  .refine(isTimeOrderValid, timeOrderIssue)
  .superRefine(checkRuleStart)
  .refine(({ householdId, visibility }) => visibility !== "shared" || householdId !== undefined, {
    path: ["visibility"],
    message: sharedEventRequiresHousehold,
  })
  .transform(({ visibility, householdId, ...event }) => ({
    ...event,
    householdId,
    visibility: visibility ?? (householdId ? "shared" as const : "private" as const),
  }));

/**
 * An edit. A repeating event also names the occurrence it was opened on (its rule date) and the scope;
 * the rule start is checked by the service, because "Wszystkie wydarzenia" moves it by as many days as `day` moved.
 */
export const updateCalendarEventSchema = z.strictObject({
  ...eventFields,
  id: calendarEventIdSchema,
  visibility: visibilitySchema,
  occurrence: daySchema.nullish().transform((value) => value ?? null),
  scope: scopeSchema.nullish().transform((value) => value ?? "all"),
  /** The series revision the form was opened on; a newer one means someone saved in between. */
  revision: revisionSchema,
  /** The exact dates a confirmation was given for (see `dropToken`); a changed set asks again. */
  confirmDrop: z.string().max(20_000).optional(),
}).refine(isTimeOrderValid, timeOrderIssue);

export const deleteCalendarEventSchema = z.strictObject({
  id: calendarEventIdSchema,
  revision: revisionSchema,
  occurrence: daySchema.nullish().transform((value) => value ?? null),
  scope: scopeSchema.nullish().transform((value) => value ?? "all"),
});

export type CreateCalendarEventInput = Omit<z.input<typeof createCalendarEventSchema>, "householdId">;
export type UpdateCalendarEventInput = z.input<typeof updateCalendarEventSchema>;
export type DeleteCalendarEventInput = z.input<typeof deleteCalendarEventSchema>;
export type RepeatRuleInput = z.input<typeof repeatRuleSchema>;
