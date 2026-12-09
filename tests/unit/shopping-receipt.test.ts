import { describe, expect, it } from "vitest";
import { shoppingReceipt } from "../../src/app/_shopping/receipt-suggestion";
import { applyReceipt, receiptFilledFields, receiptWarnings } from "../../src/app/budzet/receipt-fill";
import { normalizeReceipt } from "../../src/modules/budget/receipt/draft";
import { receiptDraftToFormValues } from "../../src/modules/budget/receipt/form-fields";
import { missingCategoryWarning, missingSellerWarning } from "../../src/modules/budget/receipt/warnings";

const now = new Date("2026-12-09T10:00:00Z");
const receipt = { seller: "Biedronka", purchaseDate: "2026-12-08", totalAmount: "87,40", currency: "PLN", category: "food" };

/** The whole way of one read into the suggestion's draft, as the form does it (server answer, adapter, draft). */
function read(raw: Record<string, unknown>, draft: Record<string, string> = {}) {
  const normalized = normalizeReceipt(raw, now);
  const { values, warnings } = shoppingReceipt(receiptDraftToFormValues(normalized), normalized.warnings);
  return applyReceipt(draft, values, warnings, "klucz", "2026-12-09");
}

describe("receipt in the shopping list's expense suggestion", () => {
  it("takes amount, date and the seller as the description, and keeps Żywność", () => {
    const next = read(receipt);
    expect(next).toMatchObject({ amount: "87,40", expenseDate: "2026-12-08", title: "Biedronka" });
    expect(next.category).toBeUndefined();
    expect(receiptFilledFields(next)).toEqual(["amount", "title", "expenseDate"]);
    expect(receiptWarnings(next)).toEqual([]);
  });

  it("leaves out the server's warnings about the description and category it fills itself", () => {
    const normalized = normalizeReceipt({ ...receipt, seller: null, category: null }, now);
    expect(normalized.warnings).toEqual([missingSellerWarning, missingCategoryWarning]);
    expect(shoppingReceipt(receiptDraftToFormValues(normalized), normalized.warnings).warnings).toEqual([]);
  });

  it("keeps the suggested description when no seller was read, without asking to fill it", () => {
    const next = read({ ...receipt, seller: null });
    expect(next.title).toBeUndefined();
    expect(receiptFilledFields(next)).toEqual(["amount", "expenseDate"]);
    expect(receiptWarnings(next)).toEqual([]);
  });

  it("warns instead of changing the category when the receipt looks like another one", () => {
    const next = read({ ...receipt, category: "transport" });
    expect(next.category).toBeUndefined();
    expect(receiptWarnings(next)).toEqual(["Paragon wygląda na kategorię Transport — sprawdź."]);
  });

  it("does not ask to pick a category when the receipt names none", () => {
    expect(receiptWarnings(read({ ...receipt, category: null }))).toEqual([]);
  });

  it("leaves the amount empty for a foreign currency", () => {
    const next = read({ ...receipt, currency: "EUR", totalAmount: "9,50" });
    expect(next.amount).toBeUndefined();
    expect(receiptWarnings(next)).toEqual(["Paragon w walucie EUR — wpisz kwotę w PLN."]);
  });

  it("falls back to the suggested description when the next receipt has no seller", () => {
    const second = read({ ...receipt, seller: null, totalAmount: "12,00" }, read(receipt));
    expect(second.title).toBeUndefined();
    expect(second.amount).toBe("12,00");
  });

  it("keeps a category the person picked by hand", () => {
    expect(read({ ...receipt, category: "bills" }, { category: "other" }).category).toBe("other");
  });
});
