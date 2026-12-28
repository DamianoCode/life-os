/** What the review's forms send. */
import { z } from "zod";
import { isoWeekday } from "../calendar/recurrence";
import { mealPlanDaySchema } from "../meal-plan/validation";
import { handOverTaskSchema, householdIdSchema, moveTaskSchema } from "../tasks/validation";
import { proposedSlots } from "./meals";
import { reviewSteps, stepStatuses } from "./vocabulary";

const text = (form: FormData, name: string) => form.get(name) ?? undefined;
const blankToNull = (value: FormDataEntryValue | null) => value === "" ? null : value;

const week = mealPlanDaySchema.refine((day) => isoWeekday(day) === 1);
const scopeSchema = z.object({ householdId: householdIdSchema.optional(), week });
export const parseScope = (form: FormData) => scopeSchema.safeParse({ householdId: text(form, "dom"), week: text(form, "week") });

const stepSchema = z.object({ step: z.enum(reviewSteps), next: z.enum(reviewSteps), status: z.enum(stepStatuses).default("done") });
export const parseStep = (form: FormData) => stepSchema.safeParse({ step: text(form, "step"), next: text(form, "next"), status: text(form, "status") });

const mealSchema = z.object({ day: mealPlanDaySchema, slot: z.enum(proposedSlots) });
export const parseMeal = (form: FormData) => mealSchema.safeParse({ day: text(form, "day"), slot: text(form, "slot") });
export const parseDish = (form: FormData) => mealSchema.extend({ recipeId: z.uuid() })
  .safeParse({ day: text(form, "day"), slot: text(form, "slot"), recipeId: text(form, "recipeId") });

/** `dish` = `<day>|<slot>|<recipe>`; the button of a single dish sends its own alone, as `only`. */
export function parseDishes(form: FormData) {
  const only = form.get("only");
  const values = only === null ? form.getAll("dish") : [only];
  return z.array(mealSchema.extend({ recipeId: z.uuid() })).min(1).max(14).safeParse(values.map((value) => {
    const [day, slot, recipeId] = String(value).split("|");
    return { day, slot, recipeId };
  }));
}

const seenTask = z.object({ id: z.uuid(), seenDay: moveTaskSchema.shape.seenDay });
/** One decision about a task; `op` names it. */
const decisionSchema = z.discriminatedUnion("op", [
  seenTask.extend({ op: z.literal("move"), day: moveTaskSchema.shape.day }),
  seenTask.extend({ op: z.literal("give"), person: handOverTaskSchema.shape.person, seenPerson: handOverTaskSchema.shape.seenPerson }),
  seenTask.extend({ op: z.literal("done") }),
  seenTask.extend({ op: z.literal("skip") }),
  seenTask.extend({ op: z.literal("delete"), series: z.boolean() }),
]);
export const parseDecision = (form: FormData) => decisionSchema.safeParse({
  op: text(form, "op"), id: text(form, "id"), seenDay: blankToNull(form.get("seenDay")), day: text(form, "day"),
  person: text(form, "person"), seenPerson: blankToNull(form.get("seenPerson")), series: form.get("series") === "1",
});
export type TaskDecision = z.output<typeof decisionSchema>;
