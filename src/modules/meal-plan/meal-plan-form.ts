import { householdIdSchema, normalizeQuantityInput } from "../kitchen/validation";
import {
  addMealPlanEntrySchema, addWeekToShoppingSchema, mealPlanEntryIdSchema, moveMealPlanEntrySchema,
  updateMealPlanEntrySchema,
} from "./validation";

const addFormSchema = addMealPlanEntrySchema.safeExtend({ householdId: householdIdSchema });
const weekShoppingFormSchema = addWeekToShoppingSchema.extend({ householdId: householdIdSchema });

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function integerField(value: FormDataEntryValue | null) {
  return typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
}

export function parseAddMealPlanEntryForm(form: FormData) {
  return addFormSchema.safeParse({
    householdId: form.get("householdId"),
    day: form.get("day"),
    slot: form.get("slot"),
    recipeId: blankToNull(form.get("recipeId")) ?? undefined,
    title: blankToNull(form.get("title")) ?? undefined,
    servings: integerField(blankToNull(form.get("servings"))) ?? undefined,
    position: integerField(blankToNull(form.get("position"))) ?? undefined,
  });
}

export function parseMoveMealPlanEntryForm(form: FormData) {
  return moveMealPlanEntrySchema.safeParse({
    id: form.get("id"),
    day: form.get("day"),
    slot: form.get("slot"),
    position: integerField(form.get("position")),
  });
}

export function parseUpdateMealPlanEntryForm(form: FormData) {
  return updateMealPlanEntrySchema.safeParse({
    id: form.get("id"),
    servings: integerField(form.get("servings")),
    note: form.has("note") ? blankToNull(form.get("note")) : undefined,
    title: form.get("title") ?? undefined,
  });
}

export function parseMealPlanEntryId(form: FormData) {
  return mealPlanEntryIdSchema.safeParse(form.get("id"));
}

export function parseAddWeekToShoppingForm(form: FormData) {
  const items = [];
  for (const key of new Set(form.keys())) {
    const row = /^sel_(\d+)$/.exec(key);
    if (!row || form.get(key) !== "on") continue;
    const index = row[1];
    items.push({
      name: form.get(`name_${index}`),
      quantity: normalizeQuantityInput(form.get(`q_${index}`)),
      unit: blankToNull(form.get(`unit_${index}`)),
    });
  }

  return weekShoppingFormSchema.safeParse({
    householdId: form.get("householdId"),
    week: form.get("week"),
    entryIds: form.getAll("entry"),
    includeAlreadyAdded: form.get("includeAlreadyAdded") === "on",
    items,
  });
}
