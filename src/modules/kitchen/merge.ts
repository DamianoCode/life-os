/**
 * Shopping list merging: adding a recipe (or a quick-add line) to a list sums what is already there instead of
 * writing "mleko" twice. Pure; the service decides what to do with the result.
 */
import type { AisleId, IngredientUnit } from "./vocabulary";

/** Lowercase (Polish rules), trimmed, single spaces. Keeps diacritics, so it can still be shown. */
export function normalizeItemName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pl-PL");
}

/**
 * A key for comparing names: `normalizeItemName` without diacritics, so "Mąka" and "maka" are the same item.
 * "ł" has no combining form, so it is replaced explicitly.
 */
export function itemNameKey(name: string): string {
  return normalizeItemName(name).normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
}

export type ExistingListItem = {
  id: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  checked: boolean;
};

export type IncomingListItem = {
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  aisle?: AisleId;
};

export type ListMerge<T extends IncomingListItem> = {
  /** New quantities for existing items; only items whose quantity actually changes. */
  updates: { id: string; quantity: number | null }[];
  /** Items to add, in the order they first appeared in `incoming`. */
  inserts: T[];
};

/** Sums away float noise like 0.1 + 0.2. */
export const tidy = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Sum of two quantities where `null` means "unspecified" ("sól do smaku", "jajka" without a number).
 * The known amount wins: 3 jajka + "jajka" stays 3, read as "at least 3". Only two unspecified amounts stay unspecified.
 */
export function addQuantities(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return tidy(a + b);
}

const unitKey = (unit: IngredientUnit | null) => unit ?? "";
/** Identity of a product for merging: same name (case and diacritics ignored) and same unit. */
export const itemKey = (name: string, unit: IngredientUnit | null) => `${itemNameKey(name)}\u0000${unitKey(unit)}`;

/** The row each product would be summed into: the first unchecked one, by `itemKey`. */
export function mergeTargets<T extends ExistingListItem>(existing: readonly T[]): Map<string, T> {
  const targets = new Map<string, T>();
  for (const item of existing) {
    if (item.checked) continue;
    const key = itemKey(item.name, item.unit);
    if (!targets.has(key)) targets.set(key, item);
  }
  return targets;
}

/**
 * Merges `incoming` into a shopping list.
 * - An incoming item merges into the first UNCHECKED existing item with the same name (case, spaces and diacritics
 *   ignored) and the same unit. Checked items were already bought, so the need is new and gets its own row.
 * - Different units stay separate (no g ↔ kg conversion): "mąka 1 kg" and "mąka 200 g" are two rows.
 * - Duplicates inside `incoming` merge into the first of them; it keeps its name and the first aisle given.
 * - Quantities add up with `addQuantities` (a known amount beats an unspecified one).
 */
export function mergeIntoList<T extends IncomingListItem>(existing: readonly ExistingListItem[], incoming: readonly T[]): ListMerge<T> {
  const targets = mergeTargets(existing);
  const updated = new Map<string, number | null>();
  const inserts: T[] = [];
  const insertIndex = new Map<string, number>();

  for (const item of incoming) {
    const key = itemKey(item.name, item.unit);
    const target = targets.get(key);
    if (target) {
      const current = updated.has(target.id) ? updated.get(target.id)! : target.quantity;
      updated.set(target.id, addQuantities(current, item.quantity));
      continue;
    }
    const index = insertIndex.get(key);
    if (index === undefined) {
      insertIndex.set(key, inserts.length);
      inserts.push({ ...item });
      continue;
    }
    const first = inserts[index];
    inserts[index] = { ...first, quantity: addQuantities(first.quantity, item.quantity), aisle: first.aisle ?? item.aisle };
    if (inserts[index].aisle === undefined) delete inserts[index].aisle;
  }

  const updates = existing
    .filter(({ id, quantity }) => updated.has(id) && updated.get(id) !== quantity)
    .map(({ id }) => ({ id, quantity: updated.get(id)! }));
  return { updates, inserts };
}
