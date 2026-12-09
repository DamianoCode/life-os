import { inputAmount, type CategoryCode } from "../plan";
import type { ReceiptDraft } from "./draft";

/** Expense form fields a receipt can fill, as the form's inputs hold them. */
export const receiptFormFields = ["amount", "title", "category", "expenseDate"] as const;
export type ReceiptFormField = (typeof receiptFormFields)[number];
export type ReceiptFormValues = Partial<Record<ReceiptFormField, string>> & { category?: CategoryCode };

/**
 * Maps a draft onto the expense form. Unknown (`null`) fields are left out, so the form keeps
 * what the person already typed there. The amount becomes the text the amount input accepts.
 */
export function receiptDraftToFormValues(draft: ReceiptDraft): ReceiptFormValues {
  const values: ReceiptFormValues = {};
  if (draft.amountMinor !== null && draft.amountMinor > 0n) values.amount = inputAmount(draft.amountMinor);
  if (draft.seller) values.title = draft.seller;
  if (draft.category) values.category = draft.category;
  if (draft.purchaseDate) values.expenseDate = draft.purchaseDate;
  return values;
}
