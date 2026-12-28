/**
 * "Add the week to the shopping list": the planned meals' ingredients, scaled to the planned servings,
 * merged into one row per product and compared with what is already in the pantry. Pure: no database, no UI.
 * The result is a proposal; the user confirms the rows (see `selected`) before anything reaches the list.
 */
import { scaleIngredients } from "../kitchen/ingredients";
import { inflectionKey } from "../kitchen/match-key";
import { addQuantities, itemKey, tidy } from "../kitchen/merge";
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
  ingredients: readonly PlannedIngredient[];
};

/** One pantry batch; batches of the same product and unit add up. */
export type PantryLike = { name: string; unit: IngredientUnit | null; quantity: number };

export type WeekShoppingItem = {
  /** `itemKey(name, unit)`: case and diacritics ignored, unit included. */
  key: string;
  /** The first shopping name seen for this product, as written. */
  name: string;
  unit: IngredientUnit | null;
  /** Total for the planned servings; `null` only when no contributing ingredient gives an amount. */
  needed: number | null;
  /**
   * What the pantry has for this row: the same unit and the same product, also in another form of its name ("szpinaku" and
   * "szpinak"). `null` without a pantry or without a matching batch (0 is a match). Stock an earlier row uses is not counted again.
   */
  inPantry: number | null;
  /** `needed − inPantry`, never below 0; `null` when `needed` is unknown. */
  toBuy: number | null;
  /** True only when every contributing ingredient is marked "usually at home" (salt, oil…). */
  usuallyAtHome: boolean;
  /**
   * Whether the row starts ticked. Not ticked when the product is usually at home. Otherwise:
   * - known amount: ticked when something is left to buy (`toBuy > 0`);
   * - unknown amount: ticked unless the pantry has some of it (no pantry row, or a row with 0, still means buy).
   */
  selected: boolean;
  /** Plan entries that need this product, in plan order, without duplicates. */
  entryIds: string[];
};

export type WeekShoppingOptions = {
  pantry?: readonly PantryLike[];
  /** Also count entries already sent to the shopping list. */
  includeAlreadyAdded?: boolean;
};

/**
 * Aggregates a week's plan into shopping rows, in order of first appearance (entry order, then ingredient order).
 * Different units stay separate rows (no g ↔ kg conversion), matching the shopping list's own merging.
 * Throws RangeError for a non-positive serving count (from `scaleIngredients`).
 */
export function planWeekShopping(entries: readonly PlannedEntry[], options: WeekShoppingOptions = {}): WeekShoppingItem[] {
  const rows = new Map<string, Omit<WeekShoppingItem, "inPantry" | "toBuy" | "selected">>();

  for (const entry of entries) {
    if (entry.addedToListAt && !options.includeAlreadyAdded) continue;
    for (const ingredient of scaleIngredients(entry.ingredients, entry.recipeServings, entry.servings)) {
      const name = (ingredient.shoppingName ?? ingredient.name).trim();
      const key = itemKey(name, ingredient.unit);
      const row = rows.get(key);
      if (!row) {
        rows.set(key, {
          key, name, unit: ingredient.unit, needed: ingredient.quantity,
          usuallyAtHome: ingredient.usuallyAtHome, entryIds: [entry.entryId],
        });
        continue;
      }
      row.needed = addQuantities(row.needed, ingredient.quantity);
      row.usuallyAtHome &&= ingredient.usuallyAtHome;
      if (!row.entryIds.includes(entry.entryId)) row.entryIds.push(entry.entryId);
    }
  }

  const pantry = options.pantry ? pantryTotals(options.pantry) : null;
  return [...rows.values()].map((row) => {
    const stock = pantryKey(row.name, row.unit);
    const inPantry = pantry?.get(stock) ?? null;
    if (pantry && inPantry !== null && row.needed !== null) pantry.set(stock, tidy(Math.max(0, inPantry - row.needed)));
    const toBuy = row.needed === null ? null : tidy(Math.max(0, row.needed - (inPantry ?? 0)));
    const selected = !row.usuallyAtHome && (toBuy === null ? inPantry === null || inPantry === 0 : toBuy > 0);
    return { ...row, inPantry, toBuy, selected };
  });
}

/** Inflection-tolerant, as in "Z tego, co mam", so what a proposal says is at home is not on the list to buy. */
const pantryKey = (name: string, unit: IngredientUnit | null) => `${inflectionKey(name)}\u0000${unit ?? ""}`;

function pantryTotals(pantry: readonly PantryLike[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const batch of pantry) {
    const key = pantryKey(batch.name, batch.unit);
    totals.set(key, tidy((totals.get(key) ?? 0) + batch.quantity));
  }
  return totals;
}
