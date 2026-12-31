import { tidy } from "../kitchen/merge";
import type { IngredientUnit } from "../kitchen/vocabulary";
import { sortBatchesFefo, type PantryBatch } from "./group";

export type ConsumptionPlan = {
  updates: { id: string; quantity: number }[];
  deletes: string[];
  consumed: number;
  shortfall: number;
};

function assertPositive(amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError(`Amount must be positive, got ${amount}`);
}

/**
 * What to store once batches of ONE product, in FEFO order, are left with `after` (only the ones something was taken from).
 * Emptied batches are deleted while the product still has stock; when everything is used up exactly one zero row
 * (the last in FEFO order) stays, so the product remains visible as "Skończyło się".
 */
export function settleBatches(ordered: readonly Pick<PantryBatch, "id" | "quantity">[], after: ReadonlyMap<string, number>): Pick<ConsumptionPlan, "updates" | "deletes"> {
  if (ordered.every((batch) => (after.get(batch.id) ?? batch.quantity) <= 0)) {
    const keep = ordered[ordered.length - 1];
    return { updates: keep ? [{ id: keep.id, quantity: 0 }] : [], deletes: ordered.slice(0, -1).map((batch) => batch.id) };
  }

  const updates: ConsumptionPlan["updates"] = [];
  const deletes: string[] = [];
  for (const { id } of ordered) {
    const quantity = after.get(id);
    if (quantity === undefined) continue;
    if (quantity === 0) deletes.push(id);
    else updates.push({ id, quantity });
  }
  return { updates, deletes };
}

/** Takes `amount` from the batches of ONE product, earliest expiry first; see `settleBatches` for the emptied ones. */
export function planConsumption(batches: readonly PantryBatch[], amount: number): ConsumptionPlan {
  assertPositive(amount);
  const ordered = sortBatchesFefo(batches);

  let remaining = amount;
  const after = new Map<string, number>();
  for (const batch of ordered) {
    if (remaining <= 0 || batch.quantity <= 0) continue;
    const take = Math.min(batch.quantity, remaining);
    after.set(batch.id, tidy(batch.quantity - take));
    remaining = tidy(remaining - take);
  }
  const shortfall = Math.max(remaining, 0);
  const consumed = tidy(amount - shortfall);

  return { ...settleBatches(ordered, after), consumed, shortfall };
}

/** Step of the +/- buttons: 100 for small metric units, 0.5 for large ones, 1 otherwise. */
export function stepFor(unit: IngredientUnit | null): number {
  if (unit === "g" || unit === "ml") return 100;
  if (unit === "kg" || unit === "l") return 0.5;
  return 1;
}

/**
 * Where the "+" button adds: among batches in stock, the one without a date (largest first), else the one expiring
 * last. An emptied placeholder is revived only when the product has no stock at all.
 */
export function planIncrease(batches: readonly PantryBatch[], amount: number): { id: string; quantity: number } | null {
  assertPositive(amount);
  const ordered = sortBatchesFefo(batches);
  if (ordered.length === 0) return null;

  const inStock = ordered.filter((batch) => batch.quantity > 0);
  const candidates = inStock.length > 0 ? inStock : ordered;
  const undated = candidates.filter((batch) => batch.expiresOn === null);
  const target = undated.length > 0
    ? undated.reduce((best, batch) => (batch.quantity > best.quantity ? batch : best))
    : candidates[candidates.length - 1];
  return { id: target.id, quantity: tidy(target.quantity + amount) };
}
