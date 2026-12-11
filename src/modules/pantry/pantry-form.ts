import { z } from "zod";
import { parseIngredientList } from "../kitchen/ingredients";
import { householdIdSchema, normalizeQuantityInput, shoppingItemInputSchema } from "../kitchen/validation";
import { stepFor } from "./consumption";
import {
  adjustPantryProductSchema, pantryAddInputSchema, pantryAddItemsSchema, pantryQuantitySchema,
  savePantryReviewSchema, transferShoppingToPantrySchema, updatePantryItemSchema, type PantryAddInput,
} from "./validation";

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

function readPantryAdditions(text: string, expiresOn: PantryAddInput["expiresOn"], location?: PantryAddInput["location"]) {
  return parseIngredientList(text, { preserveInvalidValues: true }).map(({ name, quantity, unit }) => ({
    name, quantity: quantity ?? 1, unit, expiresOn, ...(location ? { location } : {}),
  }));
}

const addFormSchema = z.object({
  householdId: householdIdSchema,
  text: z.string().trim().min(1),
  expiresOn: pantryAddInputSchema.shape.expiresOn,
  location: pantryAddInputSchema.shape.location,
}).transform(({ householdId, text, expiresOn, location }) => ({
  householdId,
  items: readPantryAdditions(text, expiresOn, location),
})).pipe(z.object({ householdId: householdIdSchema, items: pantryAddItemsSchema.min(1) }));

const reviewAdditionsSchema = z.string().trim().pipe(z.union([
  z.literal("").transform(() => []),
  z.string().transform((text) => readPantryAdditions(text, null)).pipe(pantryAddItemsSchema.min(1)),
]));
const reviewInputSchema = savePantryReviewSchema.extend({ householdId: householdIdSchema });
const transferFormSchema = transferShoppingToPantrySchema.extend({ householdId: householdIdSchema });
const reviewFormSchema = z.object({
  householdId: householdIdSchema,
  requestKey: savePantryReviewSchema.shape.requestKey,
  rows: z.array(z.object({
    id: itemIdSchema,
    quantity: pantryQuantitySchema.nullable(),
    originalQuantity: pantryQuantitySchema,
    expectedRevision: updatePantryItemSchema.shape.expectedRevision,
  })),
  additions: reviewAdditionsSchema,
}).transform(({ rows, ...fields }) => ({
  ...fields,
  changes: rows.flatMap(({ id, quantity, originalQuantity, expectedRevision }) =>
    quantity === null || quantity === originalQuantity ? [] : [{ id, quantity, expectedRevision }]),
})).pipe(reviewInputSchema);

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function normalizeRevision(value: FormDataEntryValue | null) {
  return typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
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
  return updateFormSchema.safeParse({
    id: form.get("id"),
    quantity: normalizeQuantityInput(form.get("quantity")),
    location: form.get("location"),
    expiresOn: blankToNull(form.get("expiresOn")),
    expectedRevision: normalizeRevision(form.get("expectedRevision")),
  });
}

export function parsePantryReviewForm(form: FormData) {
  const rows = [...form.entries()].flatMap(([key, value]) => {
    if (!key.startsWith("q_")) return [];
    const id = key.slice(2);
    return [{
      id,
      quantity: normalizeQuantityInput(value),
      originalQuantity: normalizeQuantityInput(form.get(`orig_${id}`)),
      expectedRevision: normalizeRevision(form.get(`rev_${id}`)),
    }];
  });
  return reviewFormSchema.safeParse({
    householdId: form.get("householdId"),
    requestKey: form.get("requestKey"),
    rows,
    additions: form.get("additions") ?? "",
  });
}

export function parsePantryItemId(form: FormData) {
  return itemIdSchema.safeParse(form.get("id"));
}

export function parsePantryTransferForm(form: FormData) {
  const items = [...form.entries()].flatMap(([key, value]) => {
    if (!key.startsWith("sel_") || value !== "on") return [];
    const shoppingItemId = key.slice(4);
    return [{
      shoppingItemId,
      quantity: normalizeQuantityInput(form.get(`q_${shoppingItemId}`)),
      unit: blankToNull(form.get(`unit_${shoppingItemId}`)),
      expiresOn: blankToNull(form.get(`exp_${shoppingItemId}`)),
      location: blankToNull(form.get(`loc_${shoppingItemId}`)) ?? undefined,
      version: blankToNull(form.get(`ver_${shoppingItemId}`)) ?? undefined,
    }];
  });
  return transferFormSchema.safeParse({
    householdId: form.get("householdId"),
    requestKey: form.get("requestKey"),
    items,
  });
}

export function parsePantryToShoppingForm(form: FormData) {
  return shoppingFormSchema.safeParse(readProduct(form));
}
