import { z } from "zod";
import { recipeServingsSchema, shoppingItemInputSchema } from "../kitchen/validation";
import { mealSlots } from "./vocabulary";
import { weekRange } from "./week";

const millisecondsPerDay = 86_400_000;

export const mealPlanDaySchema = z.iso.date()
  .refine((day) => day >= "2000-01-01" && day <= "2100-12-31");
export const mealPlanEntryIdSchema = z.uuid();
export const mealPlanEntryIdsSchema = z.array(mealPlanEntryIdSchema);

export const mealPlanTitleSchema = z.string().trim().min(1).max(120);
const entryDetails = {
  title: mealPlanTitleSchema.optional(),
  servings: recipeServingsSchema,
  note: z.string().max(200).nullable().optional(),
};
const cell = { day: mealPlanDaySchema, slot: z.enum(mealSlots) };
const position = z.number().int();

export const mealPlanRangeSchema = z.strictObject({
  from: mealPlanDaySchema,
  to: mealPlanDaySchema,
}).refine(({ from, to }) => to >= from &&
  Date.parse(to) - Date.parse(from) < 42 * millisecondsPerDay, {
  path: ["to"],
  message: "Zakres musi obejmować od 1 do 42 dni.",
});

const shoppingWeekSchema = z.string().refine((week) => {
  try {
    return mealPlanRangeSchema.safeParse(weekRange(week)).success;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
});

export const addWeekToShoppingSchema = z.strictObject({
  week: shoppingWeekSchema,
  entryIds: mealPlanEntryIdsSchema.min(1).transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]),
  items: z.array(shoppingItemInputSchema.omit({ aisle: true })),
  includeAlreadyAdded: z.boolean(),
});

export const addMealPlanEntrySchema = z.strictObject({
  ...cell,
  ...entryDetails,
  servings: entryDetails.servings.optional(),
  recipeId: z.uuid().optional(),
  position: position.optional(),
}).refine(({ recipeId, title }) => recipeId !== undefined || title !== undefined, {
  path: ["title"],
  message: "Podaj nazwę dania lub wybierz przepis.",
});

export const moveMealPlanEntrySchema = z.strictObject({
  id: mealPlanEntryIdSchema,
  ...cell,
  position,
});

export const updateMealPlanEntrySchema = z.strictObject({
  id: mealPlanEntryIdSchema,
  ...entryDetails,
});

export type AddMealPlanEntryInput = z.input<typeof addMealPlanEntrySchema>;
export type MoveMealPlanEntryInput = z.input<typeof moveMealPlanEntrySchema>;
export type UpdateMealPlanEntryInput = z.input<typeof updateMealPlanEntrySchema>;
export type AddWeekToShoppingInput = z.input<typeof addWeekToShoppingSchema>;
