/**
 * The product lines of a receipt read in Zakupy ("Ze zdjęcia" in the settlement sheet, "Mam paragon"): the extra part
 * of the answer schema and its normalisation. Pure, no database and no provider. Lines are never stored.
 */
import { cleanText, parseReceiptAmount, rawTextMaxLength, receiptOutputSchema, truncate } from "../../budget/receipt/draft";
import { shoppingItemInputSchema } from "../validation";
import type { IngredientUnit } from "../vocabulary";

/** Most product lines one receipt may bring; a longer receipt is read for its total only. */
export const receiptLinesMax = 150;
/** Most shopping list entries sent to the model; a longer list is not matched and the receipt is read for its total only. */
export const receiptCandidatesMax = 200;
/** Same limit as the list's names (`shopping_item_name_length`). */
export const receiptLineNameMax = 120;

/** Units a receipt line may give; the rest of the list's units (łyżka, szczypta…) never appear on a receipt. */
export const receiptLineUnits = ["szt", "g", "kg", "ml", "l", "opak"] as const satisfies readonly IngredientUnit[];

/** A shopping list entry the model may match a line to: to buy, or bought without an expense. Number = index + 1. */
export type ReceiptCandidate = { id: string; name: string; quantity: number | null; unit: IngredientUnit | null };

/** One product of the receipt after normalisation. `itemId` is the matched list entry, or `null` (not on the list). */
export type ReceiptLine = {
  /** As printed, for the person to recognise the line. */
  receiptName: string;
  /** Readable Polish name, used when the line is added to the list. */
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** The line's price in grosze, after its discount; shown only, never stored. */
  amountMinor: bigint | null;
  itemId: string | null;
};

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });

/**
 * The five expense fields of `receiptOutputSchema` plus `lines`. Every field is required and nullable, as strict
 * structured outputs need; counts and lengths are enforced by `normalizeReceiptLines`, not by the schema.
 */
export const shoppingReceiptOutputSchema = {
  ...receiptOutputSchema,
  properties: {
    ...receiptOutputSchema.properties,
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          receiptName: { type: "string" },
          name: nullable({ type: "string" }),
          quantity: nullable({ type: "number" }),
          unit: nullable({ type: "string", enum: [...receiptLineUnits] }),
          amount: nullable({ type: "string" }),
          item: nullable({ type: "integer" }),
        },
        required: ["receiptName", "name", "quantity", "unit", "amount", "item"],
        additionalProperties: false,
      },
    },
  },
  required: [...receiptOutputSchema.required, "lines"],
} as const;

/** Letters only, lower case, without Polish diacritics: "Opłata za torbę" → "oplata za torbe". */
function key(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[łŁ]/g, "l").toLowerCase().replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ").trim();
}

/**
 * A backstop for what the prompt already tells the model to skip: discounts, deposits, bag fees, sums, tax and payment
 * lines are not products. Matched on the start of the name, so "Torba na zakupy" goes but "torebki śniadaniowe" stays.
 */
const notProducts = /^(rabat|upust|opust|obnizk|kaucj|zwrot kaucj|reszt|gotowk|platnosc|podsum|sprzedaz opodatk)|^(oplata|oplaty|torba|torby|reklamowka|suma|razem|do zaplaty|ptu|vat)( |$)/;

function text(value: unknown): string {
  return typeof value === "string" ? truncate(cleanText(value.slice(0, rawTextMaxLength)), receiptLineNameMax) : "";
}

function itemIndex(value: unknown, count: number, used: Set<number>): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > count || used.has(value)) return null;
  used.add(value);
  return value - 1;
}

export type NormalizedLines = { status: "ok"; lines: ReceiptLine[] } | { status: "too_many" };

/**
 * Builds the lines from whatever the model returned. The receipt and the list are untrusted: names are cleaned and cut
 * to the list's limit, a line without a name or with letters nowhere is dropped, a negative amount (a discount line) is
 * dropped, and a list number counts only when it is a whole number on the list that no earlier line took. A bad number
 * makes the line "not on the list" instead of dropping it. Missing lines are no lines.
 */
export function normalizeReceiptLines(raw: unknown, candidates: readonly ReceiptCandidate[]): NormalizedLines {
  if (!Array.isArray(raw)) return { status: "ok", lines: [] };
  if (raw.length > receiptLinesMax) return { status: "too_many" };
  const used = new Set<number>();
  const lines: ReceiptLine[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const line = entry as Record<string, unknown>;
    const receiptName = text(line.receiptName);
    const name = text(line.name) || receiptName;
    if (!/\p{L}/u.test(name) || notProducts.test(key(name)) || notProducts.test(key(receiptName))) continue;
    const amountText = typeof line.amount === "string" ? line.amount.slice(0, 40).trim() : "";
    if (amountText.startsWith("-") || amountText.startsWith("−")) continue;
    const amountMinor = amountText ? parseReceiptAmount(amountText) : null;
    const quantity = shoppingItemInputSchema.shape.quantity.safeParse(line.quantity ?? null);
    const unit = typeof line.unit === "string" && (receiptLineUnits as readonly string[]).includes(line.unit) ? line.unit as IngredientUnit : null;
    const index = itemIndex(line.item, candidates.length, used);
    lines.push({
      receiptName: receiptName || name,
      name,
      quantity: quantity.success ? quantity.data : null,
      unit,
      amountMinor: amountMinor && amountMinor > 0n ? amountMinor : null,
      itemId: index === null ? null : candidates[index].id,
    });
  }
  return { status: "ok", lines };
}
