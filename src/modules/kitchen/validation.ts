import { z } from "zod";
import { aisleIds, ingredientUnits } from "./vocabulary";

const name = z.string().trim().min(1).max(120);
const quantity = z.number().positive().max(9_999_999.999).multipleOf(0.001).nullable();
const unit = z.enum(ingredientUnits).nullable();
const sourceUrl = z.string().trim().max(2000).regex(/^https?:\/\/\S+$/i)
  .pipe(z.url({ protocol: /^https?$/ })).nullish();

export const recipeIngredientSchema = z.strictObject({
  name,
  quantity,
  unit,
  note: z.string().trim().max(200).nullish(),
  usuallyAtHome: z.boolean().default(false),
});

export const recipeInputSchema = z.strictObject({
  title: name,
  servings: z.number().int().min(1).max(50),
  prepMinutes: z.number().int().min(1).max(1440).nullish(),
  instructions: z.string().max(20_000),
  sourceUrl,
  ingredients: z.array(recipeIngredientSchema),
});

export const shoppingItemInputSchema = z.strictObject({
  name,
  quantity,
  unit,
  aisle: z.enum(aisleIds).optional(),
});

export const updateShoppingItemSchema = shoppingItemInputSchema.required({ aisle: true });

export type RecipeInput = z.input<typeof recipeInputSchema>;
export type ShoppingItemInput = z.input<typeof shoppingItemInputSchema>;
export type ShoppingItemUpdate = z.input<typeof updateShoppingItemSchema>;
