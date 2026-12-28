import { z } from "zod";
import { aisleIds, ingredientUnits } from "./vocabulary";

const name = z.string().trim().min(1).max(120);
const quantity = z.number().positive().max(9_999_999.999).multipleOf(0.001).nullable();
const unit = z.enum(ingredientUnits).nullable();
const sourceUrl = z.string().trim().max(2000).regex(/^https?:\/\/\S+$/i)
  .pipe(z.url({ protocol: /^https?$/ })).nullish();

/** Cookbook title and page ("Książka, s. N"); limits match the `recipe_source_book` and `recipe_source_page_range` checks. */
export const recipeSourceBookMaxLength = 200;
export const recipeSourcePageMax = 10_000;
const sourceBook = z.string().trim().max(recipeSourceBookMaxLength).transform((value) => value || null).nullish();
const sourcePage = z.number().int().min(1).max(recipeSourcePageMax).nullish();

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
  /** Base form for the shopping list and pantry matching ("mąki" → "mąka"); only on create, the editor keeps the stored one. */
  shoppingName: name.nullish(),
});

/** Ingredient lines of one recipe, whichever way it comes. */
export const recipeIngredientsMax = 200;

export const recipeInputSchema = z.strictObject({
  title: name,
  servings: recipeServingsSchema,
  prepMinutes: z.number().int().min(1).max(1440).nullish(),
  instructions: z.string().max(20_000),
  sourceUrl,
  sourceBook,
  sourcePage,
  /**
   * `sourcePage` is the page of the PDF file, not the book's printed number (cookbook import, "s. N pliku").
   * Left out by the editor: an update then keeps the stored flag while the page stays the same.
   */
  sourcePageInFile: z.boolean().optional(),
  ingredients: z.array(recipeIngredientSchema).max(recipeIngredientsMax),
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
