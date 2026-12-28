import { itemNameKey } from "../merge";
import type { ConflictReason, SentChange } from "./protocol";

export type ChangeTarget = {
  name: string;
  checked: boolean;
  updatedAt: Date;
  expenseId: string | null;
  transferredAt: Date | null;
};

export type ChangeDecision = "apply" | "already" | ConflictReason;

/**
 * What to do with one change, given the row as it is now (locked) and as the person saw it. Pure.
 * - Already in the chosen state: nothing to do, whoever did it.
 * - Un-ticking clears the item's expense and pantry marks, so it is refused when they appeared after the person looked.
 *   Marks the person saw are theirs to clear, as on the open list.
 * - `resent` with another version: either the first request was saved and someone changed the item since, or only the
 *   latter. Applying it could undo that person's choice, so it is refused and said aloud.
 */
export function decideCheck(change: SentChange, row: ChangeTarget | undefined): ChangeDecision {
  if (!row) return "removed";
  if (row.checked === change.checked) return "already";
  const { seen } = change;
  if (itemNameKey(row.name) !== itemNameKey(seen.name)) return "renamed";
  if (!change.checked) {
    if (row.expenseId !== null && row.expenseId !== seen.expenseId) return "settled";
    if (row.transferredAt !== null && !seen.transferred) return "transferred";
  }
  // In milliseconds, as the page got it: the database keeps microseconds.
  if (change.resent && row.updatedAt.getTime() !== Date.parse(seen.updatedAt)) return "changed";
  return "apply";
}
