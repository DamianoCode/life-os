/**
 * "Add the week to the shopping list": the planned meals' ingredients, scaled to the planned servings,
 * merged into one row per product and compared with what is already in the pantry. Pure: no database, no UI.
 * The result is a proposal; the user confirms the rows (see `selected`) before anything reaches the list.
 */
import { compareNeeds, coverageOf, stockByProduct, type StockBatch } from "../kitchen/amounts";
import { scaleIngredients } from "../kitchen/ingredients";
import { inflectionKey, matchKey } from "../kitchen/match-key";
import { listName } from "../kitchen/list-name";
import { addQuantities, itemKey, itemNameKey } from "../kitchen/merge";
import { baseUnit, fitsLarger, fromBase, largerUnit, purchaseAmount, toBase } from "../kitchen/units";
import type { IngredientUnit } from "../kitchen/vocabulary";

export type PlannedIngredient = {
  name: string;
  /** The name to shop by ("dynia" for a recipe's "dyni"); `null` means `name`. */
  shoppingName: string | null;
  quantity: number | null;
  unit: IngredientUnit | null;
  usuallyAtHome: boolean;
};

export type PlannedEntry = {
  entryId: string;
  servings: number;
  recipeServings: number;
  /** When this entry was last sent to the shopping list; such entries are skipped unless asked for. */
  addedToListAt: Date | null;
  /** Cooked dishes are always skipped: what they needed is already used up. */
  cooked?: boolean;
  ingredients: readonly PlannedIngredient[];
};

/** One pantry batch; batches of the same product add up as far as their units can be compared (`compareNeeds`). */
export type PantryLike = StockBatch;

/** An item still to buy. */
export type ListLike = { name: string; unit: IngredientUnit | null };

export type WeekShoppingItem = {
  /** `itemKey` of the name and the base unit: the same row whether it is shown in g or in kg. */
  key: string;
  /** The recipe's own shopping name, else a suggestion (see `nameFor`). */
  name: string;
  /** The recipe's unit, or a handier one of the same measure; the amounts below are in it. */
  unit: IngredientUnit | null;
  /** Total for the planned servings; `null` only when no contributing ingredient gives an amount. */
  needed: number | null;
  /**
   * What the pantry has for this row, as `compareNeeds` counts it: the same product, also in another form of its name
   * ("szpinaku" and "szpinak"). `null` without a pantry or without a batch that can be compared (0 is one that ran out).
   * Stock an earlier row uses is not counted again.
   */
  inPantry: number | null;
  /** `inPantry` was weighed from a volume, or the other way round. */
  approximate: boolean;
  /** Batches at home that are not in `inPantry`: nobody knows how much they hold, or the row has no amount to compare with. */
  uncompared: readonly PantryLike[];
  /** Every batch of the product, for saying what is at home in the pantry's own words. */
  stock: readonly PantryLike[];
  /** `needed − inPantry`, never below 0; `null` when `needed` is unknown. */
  toBuy: number | null;
  /**
   * The amount to put on the list, rounded up to what one buys (`purchaseAmount`): of `toBuy`, or of `needed` when there is
   * enough at home and the row is ticked all the same. `null` when `needed` is unknown.
   */
  proposed: number | null;
  /** True only when every contributing ingredient is marked "usually at home" (salt, oil…). */
  usuallyAtHome: boolean;
  /**
   * Whether the row starts ticked. Not ticked when the product is usually at home. Otherwise:
   * - known amount: ticked when something is left to buy (`toBuy > 0`);
   * - unknown amount: ticked unless the pantry has some of it (no pantry row, or a row with 0, still means buy).
   * Stock that cannot be compared never unticks a known amount.
   */
  selected: boolean;
  /** Plan entries that need this product, in plan order, without duplicates. */
  entryIds: string[];
};

export type WeekShoppingOptions = {
  pantry?: readonly PantryLike[];
  /** What waits on the shopping list: a row takes over its name and unit, so that the two become one there. */
  list?: readonly ListLike[];
  /** Names of the household's products, for a suggestion; also when `pantry` is not to be subtracted. */
  names?: readonly string[];
  /** Also count entries already sent to the shopping list. */
  includeAlreadyAdded?: boolean;
};

type Row = {
  key: string; name: string; base: IngredientUnit | null; units: Set<IngredientUnit | null>;
  needed: number | null; usuallyAtHome: boolean; entryIds: string[];
};

/**
 * Aggregates a week's plan into shopping rows, in order of first appearance (entry order, then ingredient order).
 * Grams and kilograms, millilitres and litres add up; any other units stay separate rows, which share one stock.
 * Throws RangeError for a non-positive serving count (from `scaleIngredients`).
 */
export function planWeekShopping(entries: readonly PlannedEntry[], options: WeekShoppingOptions = {}): WeekShoppingItem[] {
  const { pantry, list = [], names = [], includeAlreadyAdded = false } = options;
  const chosen = entries.flatMap(({ ingredients }) => ingredients.flatMap(({ shoppingName }) => shoppingName ?? []));
  const suggest = suggestions(list, [...chosen, ...(pantry ?? []).map(({ name }) => name), ...names]);
  const rows = new Map<string, Row>();

  for (const entry of entries) {
    if (entry.cooked || (entry.addedToListAt && !includeAlreadyAdded)) continue;
    // In base units before scaling: scaling rounds kilograms to 10 g, and grams to one.
    const ingredients = entry.ingredients.map((item) => ({
      ...item, writtenUnit: item.unit, unit: baseUnit(item.unit), quantity: item.quantity === null ? null : toBase(item.quantity, item.unit),
    }));
    for (const { shoppingName, name: written, quantity: needed, unit: base, writtenUnit, usuallyAtHome } of scaleIngredients(ingredients, entry.recipeServings, entry.servings)) {
      const name = shoppingName?.trim() || suggest(written.trim());
      const key = itemKey(name, base);
      const row = rows.get(key);
      if (!row) {
        rows.set(key, { key, name, base, units: new Set([writtenUnit]), needed, usuallyAtHome, entryIds: [entry.entryId] });
        continue;
      }
      row.units.add(writtenUnit);
      row.needed = addQuantities(row.needed, needed);
      row.usuallyAtHome &&= usuallyAtHome;
      if (!row.entryIds.includes(entry.entryId)) row.entryIds.push(entry.entryId);
    }
  }

  const products = stockByProduct(pantry ?? []);
  const comparisons = compareNeeds([...rows.values()].map(({ name, needed, base }) => ({ name, quantity: needed, unit: base })), products);
  return [...rows.values()].map(({ base, units, needed, ...row }, index) => {
    const comparison = comparisons[index];
    const { uncompared } = comparison;
    const stock = products.get(matchKey(row.name))?.batches ?? [];
    const inPantry = comparison.kind === "incomparable" || stock.length === 0 ? null : comparison.available;
    const toBuy = needed === null ? null : comparison.kind === "incomparable" ? needed : comparison.missing;
    const selected = !row.usuallyAtHome && coverageOf(comparison) !== "enough";
    const listed = list.filter((item) => baseUnit(item.unit) === base && itemKey(item.name, base) === row.key).map((item) => item.unit);
    const unit = shownUnit(base, units, listed, [needed, inPantry, toBuy], toBuy || needed);
    const shown = (amount: number | null) => amount === null ? null : fromBase(amount, unit);
    return {
      ...row, unit, needed: shown(needed), inPantry: shown(inPantry), approximate: comparison.kind === "approximate", uncompared, stock, toBuy: shown(toBuy),
      proposed: shown(needed === null ? null : purchaseAmount(toBuy || needed, base)), selected,
    };
  });
}

/** The unit of the item already on the list, else the recipe's; kg and l from 1000 up, g and ml below a tenth of them. */
function shownUnit(
  base: IngredientUnit | null, units: ReadonlySet<IngredientUnit | null>, listed: readonly (IngredientUnit | null)[],
  amounts: readonly (number | null)[], main: number | null,
): IngredientUnit | null {
  const larger = largerUnit(base);
  // Never a unit that would round any of the amounts.
  if (larger === null || !amounts.every((amount) => amount === null || fitsLarger(amount))) return base;
  if (listed.length > 0) return listed.includes(base) && (units.has(base) || !listed.includes(larger)) ? base : larger;
  if (main === null) return units.has(base) ? base : larger;
  return main >= 1000 || (!units.has(base) && main >= 100) ? larger : base;
}

/**
 * The name to buy by when the recipe has none of its own. Recipes say "200 g ryżu"; the list, another
 * recipe of the week or the pantry may already call it "ryż" (the list first, so that the items join), and a few common words are known without them. Anything less
 * sure stays as written.
 */
function suggestions(list: readonly ListLike[], names: readonly string[]): (written: string) => string {
  const known = new Map<string, string>();
  const add = (name: string, shown: string) => { if (!known.has(inflectionKey(name))) known.set(inflectionKey(name), shown); };
  for (const { name } of list) add(name, name.trim());
  for (const name of names) add(name, nominative(name.trim()));
  return (written) => {
    const ready = known.get(inflectionKey(written));
    const own = nominative(written);
    // The same word in other letters ("Makaron") says nothing new.
    return ready === undefined || itemNameKey(ready) === itemNameKey(own) ? own : ready;
  };
}

/** "maki" without its Polish letter may be sushi or poppies. */
const nominative = (name: string) => name.toLowerCase() === "maki" ? name : listName(name, true);
