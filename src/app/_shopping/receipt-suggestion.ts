import { categoryLabels } from "../../modules/budget/plan";
import type { ReceiptFormValues } from "../../modules/budget/receipt/form-fields";

/** The shopping list suggests every expense as food; a receipt does not change that. */
export const shoppingCategory = "food";

/**
 * Server warnings that do not fit the suggestion: its description ("Zakupy spożywcze") and
 * category (Żywność) are already filled. Kept in sync with `normalizeReceipt` by a unit test.
 */
const filledBySuggestion = new Set([
  "Nie odczytano sprzedawcy. Uzupełnij opis ręcznie.",
  "Wybierz kategorię ręcznie.",
]);

/**
 * What a receipt read after "Wyczyść kupione" puts into the expense suggestion. Amount and date
 * come from the receipt and the seller replaces the description when it was read; without it the
 * description stays "Zakupy spożywcze". The category stays Żywność: when the receipt looks like
 * another one, the person gets a warning instead of a changed field.
 */
export function shoppingReceipt(values: ReceiptFormValues, warnings: string[]): { values: ReceiptFormValues; warnings: string[] } {
  const { category, ...rest } = values;
  const kept = warnings.filter((warning) => !filledBySuggestion.has(warning));
  if (category && category !== shoppingCategory) kept.push(`Paragon wygląda na kategorię ${categoryLabels[category]} — sprawdź.`);
  return { values: rest, warnings: kept };
}
