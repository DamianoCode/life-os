/** The prices part of the "Z paragonu" form: every priced line of the receipt in one field. Pure. */
import { z } from "zod";
import { receiptLinesMax, receiptLineNameMax, receiptLineUnits } from "../receipt/lines";
import { shoppingItemInputSchema } from "../validation";
import type { IngredientUnit } from "../vocabulary";

export const priceFieldNames = { lines: "priceLines", seller: "priceSeller", all: "priceAll" } as const;

/** A receipt line whose price is kept. `chosen`: the person ticked it (settled or added to the list). */
export type PriceLine = {
  /** Its place on the receipt. */
  position: number;
  receiptName: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** Whole grosze as text. */
  amount: string;
  chosen: boolean;
};

const name = z.string().trim().min(1).max(receiptLineNameMax);
export const priceLineSchema = z.strictObject({
  position: z.number().int().min(0).max(receiptLinesMax - 1),
  receiptName: name,
  name,
  quantity: shoppingItemInputSchema.shape.quantity,
  unit: z.enum(receiptLineUnits).nullable(),
  amount: z.string().regex(/^[1-9]\d{0,10}$/),
  chosen: z.boolean(),
}).refine(({ quantity, unit }) => unit === null || quantity !== null);
export const priceLinesSchema = z.array(priceLineSchema).max(receiptLinesMax)
  .refine((lines) => new Set(lines.map(({ position }) => position)).size === lines.length);

export type ReceiptPrices = { seller: string | null; lines: PriceLine[] };

/**
 * `null` without a receipt. Lines the person did not tick are kept only with the sheet's "Zapisz też ceny pozycji,
 * których nie zaznaczono". A malformed field refuses the whole save, like any other field.
 */
export function parseReceiptPrices(form: FormData): { success: true; prices: ReceiptPrices | null } | { success: false } {
  const field = form.get(priceFieldNames.lines);
  if (field === null || field === "") return { success: true, prices: null };
  if (typeof field !== "string" || field.length > 100_000) return { success: false };
  let raw: unknown;
  try {
    raw = JSON.parse(field);
  } catch {
    return { success: false };
  }
  const lines = priceLinesSchema.safeParse(raw);
  const seller = z.string().trim().max(160).nullable().safeParse(form.get(priceFieldNames.seller));
  if (!lines.success || !seller.success) return { success: false };
  const all = form.get(priceFieldNames.all) !== null;
  const kept = lines.data.filter(({ chosen }) => all || chosen);
  return { success: true, prices: kept.length > 0 ? { seller: seller.data || null, lines: kept } : null };
}
