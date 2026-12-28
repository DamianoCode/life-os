import { z } from "zod";
import { parseIngredientList } from "./ingredients";
import {
  householdIdSchema, normalizeQuantityInput, recipeServingsSchema, recipeShoppingItemsSchema,
  shoppingItemInputSchema, updateShoppingItemSchema,
} from "./validation";

const shoppingTextSchema = z.object({
  householdId: householdIdSchema,
  text: z.string().trim().min(1),
}).transform(({ householdId, text }) => ({
  householdId,
  items: parseIngredientList(text).map(({ name, quantity, unit }) => ({ name, quantity, unit })),
})).pipe(z.object({ householdId: householdIdSchema, items: z.array(shoppingItemInputSchema).min(1) }));

export const addTextError = "Wpisz produkty do dodania i sprawdź ich ilości.";

const recipeToListSchema = z.object({
  householdId: householdIdSchema,
  recipeId: z.uuid(),
  servings: recipeServingsSchema,
  items: recipeShoppingItemsSchema,
});

const shoppingCheckSchema = z.object({
  id: z.uuid(),
  checked: z.enum(["true", "false"]).transform((value) => value === "true"),
});
const shoppingEditSchema = updateShoppingItemSchema.extend({ id: z.uuid() });

function readJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function parseShoppingTextForm(form: FormData) {
  return shoppingTextSchema.safeParse({ householdId: form.get("householdId"), text: form.get("text") });
}

export function parseRecipeToListForm(form: FormData) {
  const servings = form.get("servings");
  return recipeToListSchema.safeParse({
    householdId: form.get("householdId"),
    recipeId: form.get("recipeId"),
    servings: typeof servings === "string" && /^\d+$/.test(servings.trim()) ? Number(servings) : servings,
    items: readJson(form.get("items")),
  });
}

export function parseShoppingCheckForm(form: FormData) {
  return shoppingCheckSchema.safeParse({ id: form.get("id"), checked: form.get("checked") });
}

export function parseShoppingEditForm(form: FormData) {
  const unit = form.get("unit");
  return shoppingEditSchema.safeParse({
    id: form.get("id"),
    name: form.get("name"),
    quantity: normalizeQuantityInput(form.get("quantity")),
    unit: unit === "" ? null : unit,
    aisle: form.get("aisle"),
  });
}

export function parseShoppingItemId(form: FormData) {
  return z.uuid().safeParse(form.get("id"));
}

export function parseShoppingHouseholdId(form: FormData) {
  return householdIdSchema.safeParse(form.get("householdId"));
}
