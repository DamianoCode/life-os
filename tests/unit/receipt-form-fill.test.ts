import { describe, expect, it } from "vitest";
import {
  applyReceipt, expenseTargetMonth, fromReceipt, receiptFilledFields, receiptWarnings, unmarkReceiptField,
} from "../../src/app/budzet/receipt-fill";
import { scaledSize } from "../../src/app/budzet/receipt-image";
import { receiptDraftToFormValues } from "../../src/modules/budget/receipt/form-fields";

const draft = { seller: "Sklep Testowy", purchaseDate: "2026-11-28", amountMinor: 12345n, currency: "PLN", category: "food" as const, warnings: [] };

describe("receipt draft to form values", () => {
  it("maps every known field to the form's text", () => {
    expect(receiptDraftToFormValues(draft)).toEqual({ amount: "123,45", title: "Sklep Testowy", category: "food", expenseDate: "2026-11-28" });
    expect(receiptDraftToFormValues({ ...draft, amountMinor: 5n }).amount).toBe("0,05");
    expect(receiptDraftToFormValues({ ...draft, amountMinor: 100000n }).amount).toBe("1000,00");
  });

  it("leaves out fields the receipt does not know", () => {
    expect(receiptDraftToFormValues({ ...draft, seller: null, purchaseDate: null, amountMinor: null, category: null })).toEqual({});
  });
});

describe("filling the expense draft", () => {
  it("fills known fields, keeps the rest and never sets the payment source", () => {
    const before = { title: "Wpisane ręcznie", source: "pool", requestKey: "stary" };
    const next = applyReceipt(before, { amount: "12,50", category: "food" }, ["Nie odczytano sprzedawcy. Uzupełnij opis ręcznie."], "klucz");
    expect(next).toMatchObject({ title: "Wpisane ręcznie", amount: "12,50", category: "food", source: "pool", requestKey: "klucz" });
    expect(fromReceipt(next)).toBe(true);
    expect(receiptFilledFields(next)).toEqual(["amount", "category"]);
    expect(receiptWarnings(next)).toEqual(["Nie odczytano sprzedawcy. Uzupełnij opis ręcznie."]);
  });

  it("drops the mark of a field the person edits but stays a receipt draft", () => {
    const next = unmarkReceiptField(applyReceipt({}, { amount: "1,00", title: "Sklep" }, [], "k"), "amount");
    expect(receiptFilledFields(next)).toEqual(["title"]);
    expect(fromReceipt(unmarkReceiptField(next, "title"))).toBe(true);
    expect(unmarkReceiptField({ amount: "1" }, "amount")).toEqual({ amount: "1" });
  });

  it("survives a damaged draft in browser storage", () => {
    expect(receiptWarnings({ receiptWarnings: "{" })).toEqual([]);
    expect(receiptWarnings({ receiptWarnings: '[1, "Sprawdź"]' })).toEqual(["Sprawdź"]);
    expect(receiptFilledFields({ receiptFields: "amount,source,x" })).toEqual(["amount"]);
    expect(fromReceipt({})).toBe(false);
  });
});

describe("month of the expense", () => {
  const base = { openedMonth: "2026-12", today: "2026-12-09" };

  it("keeps a manual entry in the opened month", () => {
    expect(expenseTargetMonth({ ...base, expenseDate: "2026-11-28", receipt: false })).toBe("2026-12");
  });

  it("follows the receipt date into an earlier month", () => {
    expect(expenseTargetMonth({ ...base, expenseDate: "2026-11-28", receipt: true })).toBe("2026-11");
    expect(expenseTargetMonth({ ...base, expenseDate: "2025-12-31", receipt: true })).toBe("2025-12");
    expect(expenseTargetMonth({ openedMonth: "2026-10", today: "2026-12-09", expenseDate: "2026-12-09", receipt: true })).toBe("2026-12");
  });

  it("stays in the opened month for a missing, invalid or future date", () => {
    expect(expenseTargetMonth({ ...base, expenseDate: "", receipt: true })).toBe("2026-12");
    expect(expenseTargetMonth({ ...base, expenseDate: "2026-02-30", receipt: true })).toBe("2026-12");
    expect(expenseTargetMonth({ ...base, expenseDate: "2027-01-02", receipt: true })).toBe("2026-12");
  });
});

describe("photo size before upload", () => {
  it("shrinks the longer side to 2000 px and keeps the proportions", () => {
    expect(scaledSize(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(scaledSize(1000, 6000)).toEqual({ width: 333, height: 2000 });
    expect(scaledSize(1600, 1200)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(10000, 1)).toEqual({ width: 2000, height: 1 });
  });
});
