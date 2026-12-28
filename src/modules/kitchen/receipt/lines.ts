/**
 * The product lines of a receipt read in Zakupy ("Ze zdjęcia" in the settlement sheet, "Mam paragon"): the extra part
 * of the answer schema and its normalisation. Pure, no database and no provider. Lines are never stored; only the
 * amount and unit of a line the person saves are kept on its list item (`boughtQuantity`, `boughtUnit`), and prices in the history (`prices/`).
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
export type ReceiptCandidate = {
  id: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** Never sent to the model: what the item was when the list was read, so the sheet can tell a later change. */
  checked: boolean;
  /** `checkedAt` of a bought item, `updatedAt` of one to buy (ISO): the version the save checks (`SettlementChoice`, `ToBuyChoice`). */
  version: string;
};

/** The matched list entry as the server read it with the receipt: the sheet compares it with the list now. */
export type ReceiptMatchedItem = { name: string; checked: boolean; version: string };

/** One product of the receipt after normalisation. `itemId` is the matched list entry, or `null` (not on the list). */
export type ReceiptLine = {
  /** As printed, for the person to recognise the line. */
  receiptName: string;
  /** Readable Polish name, used when the line is added to the list. */
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** The line's price in grosze, after its discount; kept in the price history (`prices/`). */
  amountMinor: bigint | null;
  /** The answer also had a discount or return line for it, so its price may be from before that: not kept. */
  priceUnsure?: true;
  itemId: string | null;
  /** The matched entry as read with the receipt; `null` with `itemId`. */
  readAs: ReceiptMatchedItem | null;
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
 * lines are not products. Only whole receipt labels and unambiguous phrases, so products that merely start like one stay
 * ("Torba termiczna", "Resztki kurczaka", "Torebki śniadaniowe"). Matched on the folded name (`key`).
 */
const notProducts = [
  // Discounts, also at the end of a product's name ("MLEKO OPUST": a discount line of the product above).
  /^(rabat|upust|opust|obnizka|promocja|promocje)( |$)/,
  /( |^)(rabat|upust|opust)$/,
  // Deposits and returnable packaging.
  /^(kaucja|kaucje|zwrot kaucji|zwrot)( |$)/,
  /\b(butelka|butelki|opakowanie|opakowania|skrzynka) zwrotn/,
  // Bag fees: the bag alone or as receipts print it.
  /^(torba|torby|torebka)( (foliowa|papierowa|plastikowa|na zakupy|reklamowka|wielorazowa|jednorazowa))?$/,
  /^(reklamowka|reklamowki)( |$)/,
  /^(oplata|oplaty)( |$)/,
  // Sums, tax and payment.
  /^(suma|razem|podsuma|do zaplaty|ptu|vat|reszta|gotowka|platnosc|sprzedaz opodatkowana|sprzed opod)( |$)/,
  // The payment card, alone or with its kind and digits ("Karta płatnicza", "KARTA ****1234"), not "Karta podarunkowa".
  /^karta( (platnicza|kredytowa|debetowa|bankowa))?( \d+)*$/,
];
const isNotProduct = (name: string) => {
  const folded = key(name);
  return notProducts.some((pattern) => pattern.test(folded));
};

/**
 * Of the lines dropped above, those that take money off a product: the model was told to subtract them itself, so when it
 * lists one anyway, nobody knows whether it did. A deposit or a returned bottle changes no price.
 */
const priceChange = /( |^)(rabat|upust|opust|obnizka|promocja|promocje|storno|zwrot)( |$)/;
const depositLine = /( |^)(kaucja|kaucje|kaucji|zwrotn\w*|butelka|butelki|skrzynka|opakowanie|opakowania)( |$)/;

/**
 * The line's amount in grosze and whether it is negative. Currency words and symbols go first, so "zł -3,49", "-3,49"
 * and "0,50-" (a discount printed with a trailing minus) are all negative. `null` amount when unreadable.
 */
export function readLineAmount(value: unknown): { amountMinor: bigint | null; negative: boolean } {
  if (typeof value !== "string") return { amountMinor: null, negative: false };
  const text = value.slice(0, 40).replace(/zł|zl|pln|eur|usd|[€$]/gi, "").replace(/\s+/g, " ").trim();
  const negative = /^[-−–]/.test(text) || /[-−–]$/.test(text);
  const unsigned = text.replace(/^[-−–]\s*/, "").replace(/\s*[-−–]$/, "");
  return { amountMinor: unsigned ? parseReceiptAmount(unsigned) : null, negative };
}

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
 * to the list's limit, a line without a name or with letters nowhere is dropped, a line that is not a product
 * (`notProducts`) or has a negative amount (a discount line) is dropped, and a list number counts only when it is a whole number on the list that no earlier line took. A bad number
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
    if (!/\p{L}/u.test(name)) continue;
    const { amountMinor, negative } = readLineAmount(line.amount);
    if (negative || isNotProduct(name) || isNotProduct(receiptName)) {
      const label = `${key(name)} ${key(receiptName)}`;
      if (!depositLine.test(label) && (negative || priceChange.test(label))) {
        // Printed under its product, or (a return) under the same name anywhere above.
        const last = lines.at(-1);
        for (const above of lines) if (above === last || key(above.receiptName) === key(receiptName)) above.priceUnsure = true;
      }
      continue;
    }
    const parsedQuantity = shoppingItemInputSchema.shape.quantity.safeParse(line.quantity ?? null);
    const quantity = parsedQuantity.success ? parsedQuantity.data : null;
    // A unit without an amount means nothing on the list ("kg" of what?).
    const unit = quantity !== null && typeof line.unit === "string" && (receiptLineUnits as readonly string[]).includes(line.unit)
      ? line.unit as IngredientUnit : null;
    const index = itemIndex(line.item, candidates.length, used);
    const candidate = index === null ? null : candidates[index];
    lines.push({
      receiptName: receiptName || name,
      name,
      quantity,
      unit,
      amountMinor: amountMinor && amountMinor > 0n ? amountMinor : null,
      itemId: candidate?.id ?? null,
      readAs: candidate && { name: candidate.name, checked: candidate.checked, version: candidate.version },
    });
  }
  return { status: "ok", lines };
}
