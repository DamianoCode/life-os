import { z } from "zod";
import { ingredientUnits } from "../kitchen/vocabulary";
import { pantryLocations } from "./vocabulary";

const MAX_QUANTITY = 9_999_999.999;

const name = z.string().trim().min(1).max(120);
const unit = z.enum(ingredientUnits).nullable();
const location = z.enum(pantryLocations);
const expiresOn = z.iso.date().refine((day) => day >= "2000-01-01" && day <= "2100-12-31").nullable();
const revision = z.number().int().min(0);

/** A stored amount: zero means "used up". */
export const pantryQuantitySchema = z.number().min(0).max(MAX_QUANTITY).multipleOf(0.001);

export const pantryAddInputSchema = z.strictObject({
  name,
  quantity: pantryQuantitySchema.positive(),
  unit,
  location: location.optional(),
  expiresOn,
});

export const pantryAddItemsSchema = z.array(pantryAddInputSchema);

export const adjustPantryProductSchema = z.strictObject({
  name,
  unit,
  delta: z.number().min(-MAX_QUANTITY).max(MAX_QUANTITY).multipleOf(0.001).refine((value) => value !== 0),
});

export const updatePantryItemSchema = z.strictObject({
  quantity: pantryQuantitySchema,
  location,
  expiresOn,
  expectedRevision: revision,
});

export const savePantryReviewSchema = z.strictObject({
  requestKey: z.uuid(),
  changes: z.array(z.strictObject({
    id: z.uuid().transform((id) => id.toLowerCase()),
    quantity: pantryQuantitySchema,
    expectedRevision: revision,
  })).refine((changes) => new Set(changes.map(({ id }) => id)).size === changes.length),
  additions: pantryAddItemsSchema,
});

export type PantryAddInput = z.output<typeof pantryAddInputSchema>;
export type AdjustPantryProductInput = z.input<typeof adjustPantryProductSchema>;
export type UpdatePantryItemInput = z.input<typeof updatePantryItemSchema>;
export type SavePantryReviewInput = z.input<typeof savePantryReviewSchema>;
