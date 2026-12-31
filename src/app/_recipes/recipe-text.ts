import { unitAbbreviations } from "../../modules/kitchen/ingredients";
import type { IngredientUnit } from "../../modules/kitchen/vocabulary";

/** Polish plural: 1 porcja, 2–4 porcje, 5+ porcji (12–14 always the last form). */
export function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const tens = count % 100;
  const units = count % 10;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

export const servingsLabel = (count: number) => `${count} ${plural(count, "porcja", "porcje", "porcji")}`;
export const ingredientCountLabel = (count: number) => `${count} ${plural(count, "składnik", "składniki", "składników")}`;

/** "45 min", "1 godz.", "1 godz. 30 min". */
export function prepTimeLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} godz.` : `${hours} godz. ${rest} min`;
}

const plainNumber = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 3, useGrouping: false });

/** A quantity as a user types it back into a field: "1,5", "200". */
export function quantityText(quantity: number | null): string {
  return quantity === null ? "" : plainNumber.format(quantity);
}

/**
 * One ingredient as a line the ingredient parser reads back: "200 g mąki (przesiana)".
 * Used to prefill the plain text field when the editor runs without JavaScript.
 */
export function ingredientLine({ quantity, unit, name, note }: {
  quantity: number | null; unit: IngredientUnit | null; name: string; note: string | null;
}): string {
  const amount = quantity === null ? "" : [quantityText(quantity), unit ? unitAbbreviations[unit] : ""].filter(Boolean).join(" ");
  return [amount, name, note ? `(${note})` : ""].filter(Boolean).join(" ");
}

/**
 * Instructions as separate steps: one per non-blank line, with any numbering or bullet the author typed removed
 * (the list numbers them again).
 */
export function instructionSteps(instructions: string): string[] {
  return instructions.split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:(?:krok\s+)?\d+[.):](?=\s)|[-–—•*·](?=\s))\s*/i, "").trim())
    .filter(Boolean);
}

/**
 * "Masz w domu 5 z 7 składników", "… 1 z 1 składnika" (after "z" the genitive: składnika, then składników).
 * Counts products there is enough of for the recipe's servings.
 */
export const pantryCoverageLabel = (available: number, needed: number) =>
  `Masz w domu ${available} z ${needed} ${needed === 1 ? "składnika" : "składników"}`;

/**
 * "Kuchnia domowa, s. 42", "Kuchnia domowa", "s. 42"; `null` without a book and a page. `inFile`: the page
 * is the page of the PDF file, not the book's printed number ("Kuchnia domowa, s. 12 pliku").
 */
export function bookSourceLabel(book: string | null, page: number | null, inFile = false): string | null {
  const pageText = page === null ? null : `s. ${page}${inFile ? " pliku" : ""}`;
  if (book && pageText) return `${book}, ${pageText}`;
  return book || pageText;
}
