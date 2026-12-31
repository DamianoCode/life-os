import { z } from "zod";
import { ingredientUnits } from "../kitchen/vocabulary";
import { recipeIngredientsMax, recipeServingsSchema } from "../kitchen/validation";
import { pantryQuantitySchema } from "../pantry/validation";
import { packageUnits } from "../pantry/vocabulary";

const id = z.uuid().transform((value) => value.toLowerCase());
const amount = pantryQuantitySchema.positive();

export const cookingIdSchema = id;
/** What is cooked: a recipe on its own, or a dish of the meal plan. */
export const cookingSourceSchema = z.union([z.strictObject({ recipeId: id }), z.strictObject({ entryId: id })]);

export const cookSchema = z.strictObject({
  /** Names the cooking, so the same form sent again is the same cooking. */
  requestKey: id,
  source: cookingSourceSchema,
  servings: recipeServingsSchema,
  /** Every ingredient the sheet showed: which ones go, and how much the person said. */
  rows: z.array(z.strictObject({
    id, include: z.boolean(), amount: z.strictObject({ quantity: amount, unit: z.enum(ingredientUnits).nullable() }).nullable(),
  })).max(recipeIngredientsMax),
  sizes: z.array(z.strictObject({ batchId: id, quantity: amount, unit: z.enum(packageUnits) })),
  /** The batches the plan on the screen was made from. */
  seen: z.array(z.strictObject({ id, revision: z.number().int().min(0) })),
});

export type CookingSource = z.output<typeof cookingSourceSchema>;
export type CookInput = z.input<typeof cookSchema>;
