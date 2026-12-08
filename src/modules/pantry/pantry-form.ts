import { z } from "zod";
import { parseIngredientList } from "../kitchen/ingredients";
import { householdIdSchema, normalizeQuantityInput, shoppingItemInputSchema } from "../kitchen/validation";
import { stepFor } from "./consumption";
import { adjustPantryProductSchema, pantryAddInputSchema, updatePantryItemSchema } from "./validation";

const itemIdSchema = z.uuid().transform((id) => id.toLowerCase());
const productSchema = adjustPantryProductSchema.pick({ name: true, unit: true }).extend({ householdId: householdIdSchema });
const shoppingFormSchema = shoppingItemInputSchema.pick({ name: true, unit: true })
  .extend({ householdId: householdIdSchema });
const adjustFormSchema = productSchema.extend({ direction: z.enum(["up", "down"]) })
  .transform(({ direction, unit, ...fields }) => ({
    ...fields,
    unit,
    delta: (direction === "up" ? 1 : -1) * stepFor(unit),
  }));
const updateFormSchema = updatePantryItemSchema.extend({ id: itemIdSchema });
const addFormSchema = z.object({
  householdId: householdIdSchema,
  text: z.string().trim().min(1),
  expiresOn: pantryAddInputSchema.shape.expiresOn,
  location: pantryAddInputSchema.shape.location,
}).transform(({ householdId, text, expiresOn, location }) => ({
  householdId,
  items: parseIngredientList(text, { preserveInvalidValues: true }).map(({ name, quantity, unit }) => ({
    name, quantity: quantity ?? 1, unit, expiresOn, ...(location ? { location } : {}),
  })),
})).pipe(z.object({ householdId: householdIdSchema, items: z.array(pantryAddInputSchema).min(1) }));

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function readProduct(form: FormData) {
  return { householdId: form.get("householdId"), name: form.get("name"), unit: blankToNull(form.get("unit")) };
}

export function parsePantryTextForm(form: FormData) {
  return addFormSchema.safeParse({
    householdId: form.get("householdId"),
    text: form.get("text"),
    expiresOn: blankToNull(form.get("expiresOn")),
    location: blankToNull(form.get("location")) ?? undefined,
  });
}

export function parsePantryAdjustForm(form: FormData) {
  return adjustFormSchema.safeParse({ ...readProduct(form), direction: form.get("direction") });
}

export function parsePantryUpdateForm(form: FormData) {
  const revision = form.get("expectedRevision");
  return updateFormSchema.safeParse({
    id: form.get("id"),
    quantity: normalizeQuantityInput(form.get("quantity")),
    location: form.get("location"),
    expiresOn: blankToNull(form.get("expiresOn")),
    expectedRevision: typeof revision === "string" && /^\d+$/.test(revision.trim()) ? Number(revision) : revision,
  });
}

export function parsePantryItemId(form: FormData) {
  return itemIdSchema.safeParse(form.get("id"));
}

export function parsePantryToShoppingForm(form: FormData) {
  return shoppingFormSchema.safeParse(readProduct(form));
}
