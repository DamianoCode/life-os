/**
 * Grams and kilograms, millilitres and litres: the only units one can turn into another without knowing the product.
 * Spoons, glasses, pieces and packages stay what they are. Pure.
 */
import { tidy } from "./merge";
import type { IngredientUnit } from "./vocabulary";

const large = { kg: "g", l: "ml" } as const;
const largeOf = { g: "kg", ml: "l" } as const;
type LargeUnit = keyof typeof large;
const isLarge = (unit: IngredientUnit | null): unit is LargeUnit => unit === "kg" || unit === "l";

/** The unit amounts are added up in: g for kg, ml for l, any other unit itself. */
export const baseUnit = (unit: IngredientUnit | null): IngredientUnit | null => isLarge(unit) ? large[unit] : unit;
/** An amount in `baseUnit(unit)`. Exact: amounts have at most three decimals. */
export const toBase = (quantity: number, unit: IngredientUnit | null): number => isLarge(unit) ? tidy(quantity * 1000) : quantity;
/** kg for g, l for ml; `null` for the rest. */
export const largerUnit = (base: IngredientUnit | null): LargeUnit | null => base === "g" || base === "ml" ? largeOf[base] : null;
/** An amount of the base unit in `unit`, which has the same base. */
export const fromBase = (quantity: number, unit: IngredientUnit | null): number => isLarge(unit) ? tidy(quantity / 1000) : quantity;
/** Whether kg or l can say this amount to the gram or millilitre, with the three decimals an amount may have. */
export const fitsLarger = (quantity: number): boolean => Number.isInteger(quantity);
