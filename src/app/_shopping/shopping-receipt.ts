import { categoryLabels } from "../../modules/budget/plan";
import type { ReceiptFormValues } from "../../modules/budget/receipt/form-fields";
import { missingCategoryWarning, missingSellerWarning } from "../../modules/budget/receipt/warnings";

/** The shopping list suggests every expense as food; a receipt does not change that. */
export const shoppingCategory = "food";

/** Server warnings that do not fit the shopping expense: its description and category are already filled. */
const filledByShopping = new Set([missingSellerWarning, missingCategoryWarning]);

/**
 * What a receipt read in the shopping list's "Zapisz wydatek" puts into the form. Amount and date
 * come from the receipt and the seller replaces the description when it was read; without it the
 * description stays "Zakupy spożywcze". The category stays Żywność: when the receipt looks like
 * another one, the person gets a warning instead of a changed field.
 */
export function shoppingReceipt(values: ReceiptFormValues, warnings: string[]): { values: ReceiptFormValues; warnings: string[] } {
  const { category, ...rest } = values;
  const kept = warnings.filter((warning) => !filledByShopping.has(warning));
  if (category && category !== shoppingCategory) kept.push(`Paragon wygląda na kategorię ${categoryLabels[category]} — sprawdź.`);
  return { values: rest, warnings: kept };
}
