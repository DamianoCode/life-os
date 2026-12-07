import { z } from "zod";
import { aisleIds, ingredientUnits } from "./vocabulary";

const name = z.string().trim().min(1).max(120);
const quantity = z.number().positive().max(9_999_999.999).multipleOf(0.001).nullable();
const unit = z.enum(ingredientUnits).nullable();
const sourceUrl = z.string().trim().max(2000).regex(/^https?:\/\/\S+$/i)
  .pipe(z.url({ protocol: /^https?$/ })).nullish();

export const householdIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const recipeServingsSchema = z.number().int().min(1).max(50);

/** Leave invalid input intact so the schema can report it. */
export function normalizeQuantityInput(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const amount = value.trim();
  if (amount === "") return null;
  return /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(amount) ? Number(amount.replace(",", ".")) : value;
}

export const recipeIngredientSchema = z.strictObject({
  name,
  quantity,
  unit,
  note: z.string().trim().max(200).nullish(),
  usuallyAtHome: z.boolean().default(false),
});

export const recipeInputSchema = z.strictObject({
  title: name,
  servings: recipeServingsSchema,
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

export const recipeShoppingItemsSchema = z.array(shoppingItemInputSchema.omit({ aisle: true }).extend({
  ingredientId: z.uuid().transform((id) => id.toLowerCase()),
  rememberName: z.boolean(),
})).min(1).refine((items) => new Set(items.map(({ ingredientId }) => ingredientId)).size === items.length);

export type RecipeInput = z.input<typeof recipeInputSchema>;
export type ShoppingItemInput = z.input<typeof shoppingItemInputSchema>;
export type ShoppingItemUpdate = z.input<typeof updateShoppingItemSchema>;
export type RecipeShoppingItemInput = z.input<typeof recipeShoppingItemsSchema>[number];
