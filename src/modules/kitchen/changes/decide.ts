import { itemNameKey, tidy } from "../merge";
import type { AddChange, CheckChange, ConflictReason } from "./protocol";

export type ChangeTarget = {
  name: string;
  checked: boolean;
  updatedAt: Date;
  expenseId: string | null;
  transferredAt: Date | null;
};

export type ChangeDecision = "apply" | "already" | ConflictReason;

/**
 * What to do with a tick that was not saved before, given the row as it is now (locked) and as the person saw it. Pure.
 * - Already in the chosen state: nothing to do, whoever did it.
 * - Un-ticking clears the item's expense and pantry marks, so it is refused when they appeared after the person looked.
 *   Marks the person saw are theirs to clear, as on the open list.
 */
export function decideCheck(change: CheckChange, row: ChangeTarget | undefined): ChangeDecision {
  if (!row) return "removed";
  if (row.checked === change.checked) return "already";
  const { seen } = change;
  if (itemNameKey(row.name) !== itemNameKey(seen.name)) return "renamed";
  if (!change.checked) {
    if (row.expenseId !== null && row.expenseId !== seen.expenseId) return "settled";
    if (row.transferredAt !== null && !seen.transferred) return "transferred";
  }
  return "apply";
}

/**
 * How to take back an addition that was saved. `inserted`: it made the row. A row that is no longer what the addition
 * left behind (another amount written by someone, a saved expense, already in the pantry) stays, and that is said aloud.
 */
export function decideUndo(
  change: Pick<AddChange, "name" | "quantity">, inserted: boolean,
  row: Pick<ChangeTarget, "name" | "expenseId" | "transferredAt"> & { quantity: number | null },
): "delete" | "changed" | { quantity: number } {
  if (row.expenseId !== null || row.transferredAt !== null || itemNameKey(row.name) !== itemNameKey(change.name)) return "changed";
  if (inserted && row.quantity === change.quantity) return "delete";
  if (row.quantity !== null && change.quantity !== null && row.quantity > change.quantity) return { quantity: tidy(row.quantity - change.quantity) };
  return "changed";
}
