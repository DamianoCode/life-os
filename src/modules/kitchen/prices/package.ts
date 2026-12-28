/**
 * What a receipt line's price can be compared by: a kilogram, a litre or a piece. Pure. When the amount is not certain
 * the answer is `null`: the price is then only the price of a package, compared with nothing.
 */
import { itemNameKey } from "../merge";
import { matchKey } from "../match-key";
import type { IngredientUnit } from "../vocabulary";

export type PriceBase = "kg" | "l" | "szt";
export const baseLabels: Record<PriceBase, string> = { kg: "kg", l: "l", szt: "szt." };

/** `milli`: grams, millilitres or thousandths of a piece. */
type Size = { base: PriceBase; milli: number };
/** Found in a name: a size with its multipack count (1 for one package), nothing, or something that cannot be read for sure. */
type PackageReading = { kind: "size"; size: Size; multipack: number } | { kind: "none" } | { kind: "unclear" };

const metric: Record<string, { base: "kg" | "l"; factor: number }> = {
  kg: { base: "kg", factor: 1000 }, dag: { base: "kg", factor: 10 }, g: { base: "kg", factor: 1 }, gr: { base: "kg", factor: 1 },
  l: { base: "l", factor: 1000 }, cl: { base: "l", factor: 10 }, ml: { base: "l", factor: 1 },
};
const number = String.raw`\d+(?:[.,]\d+)?`;
const unitWord = "(kg|dag|gr|g|ml|cl|l)";
const before = String.raw`(?<![\p{L}\d.,])`;
const after = String.raw`(?![\p{L}\d])`;
// "6x1,5L"; "1,5L x6"; "200G"; "10SZT". A size in a name is always a number followed by its unit.
const patterns = {
  multipack: String.raw`${before}(\d{1,3})\s*[x×*]\s*(${number})\s*${unitWord}\.?${after}`,
  reversed: String.raw`${before}(${number})\s*${unitWord}\.?\s*[x×*]\s*(\d{1,3})${after}`,
  single: String.raw`${before}(${number})\s*${unitWord}\.?${after}`,
  count: String.raw`${before}(\d{1,3})\s*(?:szt|sztuk|sztuki|rolek|rolki|tabletek|kapsułek|torebek|saszetek)\.?${after}`,
};
const every = new RegExp(Object.values(patterns).map((pattern) => `(?:${pattern})`).join("|"), "giu");

/** A package between 1 g and 50 kg (or ml and l); anything else was misread. */
const plausible = (milli: number) => milli >= 1 && milli <= 50_000;
const decimal = (text: string) => Number(text.replace(",", "."));

export function readPackage(name: string): PackageReading {
  const found = [...name.normalize("NFC").toLocaleLowerCase("pl-PL").matchAll(every)];
  if (found.length === 0) return { kind: "none" };
  // Two sizes ("500G+100G", "170G/120G", "4SZT 125G"): no telling which is the package.
  if (found.length > 1) return { kind: "unclear" };
  const [, multi, multiSize, multiUnit, reversedSize, reversedUnit, reversedCount, size, unit, count] = found[0];
  if (count) {
    const pieces = Number(count);
    return pieces >= 1 ? { kind: "size", size: { base: "szt", milli: pieces * 1000 }, multipack: 1 } : { kind: "unclear" };
  }
  const text = multiSize ?? reversedSize ?? size;
  const { base, factor } = metric[multiUnit ?? reversedUnit ?? unit];
  const milli = Math.round(decimal(text) * factor);
  const multipack = Number(multi ?? reversedCount ?? 1);
  // "1.000G" may be a kilogram or a gram.
  if (!plausible(milli) || multipack < 1 || (factor === 1 && /[.,]/.test(text))) return { kind: "unclear" };
  return { kind: "size", size: { base, milli }, multipack };
}

/** "Masło extra 200 g" → "Masło extra": the size is compared through the price, so it does not make another product. */
export function withoutPackage(name: string): string {
  const text = name.normalize("NFC").replace(every, " ").replace(/\s+/g, " ").replace(/[\s,;/(+-]+$/, "").trim();
  return /\p{L}{2}/u.test(text) ? text : name.trim();
}

/** The key two names of one product share: no package size, case, diacritics or typical Polish endings. */
export function productKey(name: string): string {
  const text = withoutPackage(name);
  return matchKey(text) || itemNameKey(text);
}

export type PricedLine = { receiptName: string; quantity: number | null; unit: IngredientUnit | null; amountMinor: bigint };

export type LineMeasure = {
  /** What the whole line holds, or `null` when it is not certain. */
  total: Size | null;
  /** Packages (or pieces) bought; `null` for goods sold by weight and when the receipt gave no count. */
  packs: number | null;
  /** One package's content, when its name says so. */
  pack: Size | null;
  /** Pieces counted by the till alone, with nothing in the name about a size (`demotePlain`). */
  plain: boolean;
};

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.005);

/**
 * How much a line holds. The till's own weight ("0,535 kg") or volume counts as it is, unless the name gives a package it
 * is not a multiple of. Pieces and packages need a size in the name; without one, whole pieces ("5 szt") are compared by
 * the piece. A count that may be the package's own ("6x1,5L", 6 szt) and a missing count are not certain.
 */
export function measureLine({ receiptName, quantity, unit }: Pick<PricedLine, "receiptName" | "quantity" | "unit">): LineMeasure {
  const reading = readPackage(receiptName);
  const pack: Size | null = reading.kind === "size" ? { base: reading.size.base, milli: reading.size.milli * reading.multipack } : null;
  const unknown: LineMeasure = { total: null, packs: null, pack: null, plain: false };
  if (quantity === null || !(quantity > 0)) return unknown;

  const weighed = unit ? metric[unit] : undefined;
  if (weighed) {
    const total: Size = { base: weighed.base, milli: Math.round(quantity * weighed.factor) };
    if (total.milli < 1) return unknown;
    if (reading.kind === "none") return { total, packs: null, pack: null, plain: false };
    if (!pack || pack.base !== total.base) return unknown;
    const packs = Math.round(total.milli / pack.milli);
    return packs >= 1 && near(packs * pack.milli, total.milli) ? { total, packs, pack, plain: false } : unknown;
  }
  if (unit !== null && unit !== "szt" && unit !== "opak") return unknown;
  if (!Number.isInteger(quantity)) return unknown;
  if (reading.kind === "unclear") return { ...unknown, packs: quantity };
  if (!pack) return { total: unit === "szt" ? { base: "szt", milli: quantity * 1000 } : null, packs: quantity, pack: null, plain: true };
  // The model may repeat the package's own count as the bought amount.
  if (reading.kind === "size" && reading.multipack > 1 && reading.multipack === quantity) return unknown;
  if (pack.base === "szt" && pack.milli === quantity * 1000 && quantity > 1) {
    // "JAJKA 10SZT", 10 szt: ten eggs, not ten boxes. Two or three may be either.
    return quantity >= 6 ? { total: pack, packs: 1, pack, plain: false } : unknown;
  }
  return { total: { base: pack.base, milli: pack.milli * quantity }, packs: quantity, pack, plain: false };
}

/** Half up, in whole grosze: the price of a kilogram, a litre or a piece. */
export function pricePerBase(amountMinor: bigint, milli: number): bigint {
  const amount = BigInt(milli);
  return (amountMinor * 2000n + amount) / (amount * 2n);
}
