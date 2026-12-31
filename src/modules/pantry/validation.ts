import { z } from "zod";
import { ingredientUnits } from "../kitchen/vocabulary";
import { countedInPackages } from "../kitchen/amounts";
import { packageUnits, pantryLocations } from "./vocabulary";

const MAX_QUANTITY = 9_999_999.999;

const name = z.string().trim().min(1).max(120);
const unit = z.enum(ingredientUnits).nullable();
const location = z.enum(pantryLocations);
const expiresOn = z.iso.date().refine((day) => day >= "2000-01-01" && day <= "2100-12-31").nullable();
const revision = z.number().int().min(0);

/** A stored amount: zero means "used up". */
export const pantryQuantitySchema = z.number().min(0).max(MAX_QUANTITY).multipleOf(0.001);

const packageColumns = {
  /** What one package holds ("po 500 g"); both or neither. */
  packageQuantity: pantryQuantitySchema.positive().nullable().optional(),
  packageUnit: z.enum(packageUnits).nullable().optional(),
};
type PackageInput = { packageQuantity?: number | null; packageUnit?: string | null };
const packageComplete = ({ packageQuantity, packageUnit }: PackageInput) => (packageQuantity ?? null) === null === ((packageUnit ?? null) === null);
/** Only what is counted has packages: "2 l po 500 ml" says nothing. */
const packageCounted = ({ unit: counted, packageQuantity }: PackageInput & { unit: z.output<typeof unit> }) =>
  (packageQuantity ?? null) === null || countedInPackages(counted);

const pantryAddColumns = z.strictObject({
  name,
  quantity: pantryQuantitySchema.positive(),
  unit,
  location: location.optional(),
  expiresOn,
  ...packageColumns,
});
export const pantryAddInputSchema = pantryAddColumns.refine(packageComplete).refine(packageCounted);

export const pantryAddItemsSchema = z.array(pantryAddInputSchema);

const shoppingTransferItemSchema = pantryAddColumns.omit({ name: true }).extend({
  shoppingItemId: z.uuid().transform((id) => id.toLowerCase()),
  /**
   * `updated_at` of the shopping row as the sheet showed it (ISO): the suggestion came from that version. Left out only
   * by callers that show no suggestion; the sheet always sends it.
   */
  version: z.iso.datetime().optional(),
}).refine(packageComplete).refine(packageCounted);

export const transferShoppingToPantrySchema = z.strictObject({
  requestKey: z.uuid(),
  items: z.array(shoppingTransferItemSchema).min(1)
    .refine((items) => new Set(items.map(({ shoppingItemId }) => shoppingItemId)).size === items.length),
});

export const adjustPantryProductSchema = z.strictObject({
  name,
  unit,
  delta: z.number().min(-MAX_QUANTITY).max(MAX_QUANTITY).multipleOf(0.001).refine((value) => value !== 0),
});

export const updatePantryItemSchema = z.strictObject({
  quantity: pantryQuantitySchema,
  location,
  expiresOn,
  /** Left out: the size stays as it is. */
  ...packageColumns,
  expectedRevision: revision,
}).refine(packageComplete);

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
export type TransferShoppingToPantryInput = z.input<typeof transferShoppingToPantrySchema>;
