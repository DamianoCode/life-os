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

/** An amount as people say it: kilograms and litres from 1000 up, when that loses nothing. */
export function readable(quantity: number, unit: IngredientUnit | null): { quantity: number; unit: IngredientUnit | null } {
  const [base, amount] = [baseUnit(unit), toBase(quantity, unit)];
  const larger = largerUnit(base);
  return larger && amount >= 1000 && fitsLarger(amount) ? { quantity: fromBase(amount, larger), unit: larger } : { quantity: amount, unit: base };
}

/** Steps for what is bought by weight or volume, in g or ml: from this amount up, in steps of so many. */
const steps = [[1000, 50], [100, 25], [10, 5], [0, 1]] as const;

/**
 * An amount as one buys it, rounded up: whole pieces and packages, 850 g for 833 g, half a spoon. Only for what goes to
 * the shopping list; what a recipe needs and what is at home stay exact.
 */
export function purchaseAmount(quantity: number, unit: IngredientUnit | null): number {
  const base = baseUnit(unit);
  const amount = toBase(quantity, unit);
  const step = base === "g" || base === "ml" ? steps.find(([from]) => amount >= from)![1]
    : base === null || base === "szt" || base === "opak" ? 1 : 0.5;
  // The tenth decimal keeps 0.3 / 0.1 from becoming four.
  return fromBase(Math.ceil(Number((amount / step).toFixed(10))) * step, unit);
}
