/**
 * What "Przenieś do zapasów" suggests for a bought item: the amount the receipt says was bought, else the list's
 * amount, else 1. Pure and safe for the browser. Units are never converted: a receipt in other units than the list
 * gives its own amount and unit, and the note shows both.
 */
import { formatExactQuantity } from "./ingredients";
import type { IngredientUnit } from "./vocabulary";

export type TransferSource = "receipt" | "list" | "default";

/** The list item as the sheet has it: its own quantity and what the receipt said was bought (`null` without one). */
export type TransferItem = {
  quantity: number | null;
  unit: IngredientUnit | null;
  bought: { quantity: number; unit: IngredientUnit | null } | null;
};

export type TransferSuggestion = {
  quantity: number;
  unit: IngredientUnit | null;
  source: TransferSource;
  /** "z paragonu 2 szt.", "na liście 1 l · z paragonu 2 szt.", "na liście 1 l", or nothing. */
  note: string | null;
};

export function transferSuggestion({ quantity, unit, bought }: TransferItem): TransferSuggestion {
  const listed = quantity === null ? null : `na liście ${formatExactQuantity(quantity, unit)}`;
  if (bought) {
    const receipt = `z paragonu ${formatExactQuantity(bought.quantity, bought.unit)}`;
    // The same amount on both (a line added from the receipt, or a list that guessed right): saying it once is enough.
    const same = quantity === bought.quantity && unit === bought.unit;
    return { quantity: bought.quantity, unit: bought.unit, source: "receipt", note: listed && !same ? `${listed} · ${receipt}` : receipt };
  }
  if (quantity !== null) return { quantity, unit, source: "list", note: listed };
  return { quantity: 1, unit, source: "default", note: null };
}
