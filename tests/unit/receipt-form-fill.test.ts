import { describe, expect, it } from "vitest";
import {
  applyReceipt, expenseTargetMonth, fromReceipt, latestToday, receiptFilledFields, receiptWarnings, unmarkReceiptField,
} from "../../src/app/budzet/receipt-fill";
import { scaledSize } from "../../src/app/_images/draw";
import { prepareReceiptUpload, withReceiptType } from "../../src/app/budzet/receipt-image";
import { receiptImageMaxSide, receiptMaxBytes } from "../../src/modules/budget/receipt/limits";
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
    const next = applyReceipt(before, { amount: "12,50", category: "food" }, ["Nie odczytano sprzedawcy. Uzupełnij opis ręcznie."], "klucz", "2026-12-09");
    expect(next).toMatchObject({ title: "Wpisane ręcznie", amount: "12,50", category: "food", source: "pool", requestKey: "klucz" });
    expect(fromReceipt(next)).toBe(true);
    expect(receiptFilledFields(next)).toEqual(["amount", "category"]);
    expect(receiptWarnings(next)).toEqual(["Nie odczytano sprzedawcy. Uzupełnij opis ręcznie."]);
  });

  it("drops the mark of a field the person edits but stays a receipt draft", () => {
    const next = unmarkReceiptField(applyReceipt({}, { amount: "1,00", title: "Sklep" }, [], "k", "2026-12-09"), "amount");
    expect(receiptFilledFields(next)).toEqual(["title"]);
    expect(fromReceipt(unmarkReceiptField(next, "title"))).toBe(true);
    expect(unmarkReceiptField({ amount: "1" }, "amount")).toEqual({ amount: "1" });
  });

  it("leaves nothing of an earlier receipt after the next read", () => {
    const first = applyReceipt({ source: "pool" }, { amount: "123,45", title: "Sklep A", category: "food", expenseDate: "2026-11-29" }, [], "k", "2026-12-09");
    expect(expenseTargetMonth({ openedMonth: "2026-12", expenseDate: first.expenseDate, receipt: true, today: "2026-12-09" })).toBe("2026-11");
    // The second receipt is in euro and has no readable date or category.
    const second = applyReceipt(first, { title: "Café Berlin" }, ["Paragon w walucie EUR — wpisz kwotę w PLN."], "k", "2026-12-09");
    expect(second).toEqual({
      source: "pool", requestKey: "k", title: "Café Berlin",
      receiptFields: "title", receiptWarnings: '["Paragon w walucie EUR — wpisz kwotę w PLN."]', receiptToday: "2026-12-09",
    });
    // Back to the opened month: the empty date falls back to the form's default.
    expect(expenseTargetMonth({ openedMonth: "2026-12", expenseDate: second.expenseDate ?? "2026-12-09", receipt: true, today: "2026-12-09" })).toBe("2026-12");
  });

  it("keeps what the person typed over an earlier receipt", () => {
    const first = applyReceipt({}, { amount: "123,45", title: "Sklep A", expenseDate: "2026-11-29" }, [], "k", "2026-12-09");
    const edited = unmarkReceiptField({ ...first, amount: "100,00" }, "amount");
    const second = applyReceipt(edited, { title: "Sklep B" }, [], "k", "2026-12-09");
    expect(second.amount).toBe("100,00");
    expect(second.expenseDate).toBeUndefined();
    expect(receiptFilledFields(second)).toEqual(["title"]);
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

describe("a form left open over midnight", () => {
  // The page was rendered on 30 November; the receipt was read on 1 December (Warsaw).
  const draft = applyReceipt({}, { expenseDate: "2026-12-01", amount: "5,00" }, [], "k", "2026-12-01");

  it("takes the newer day of the read for the date limit and the month", () => {
    const today = latestToday("2026-11-30", draft);
    expect(today).toBe("2026-12-01");
    expect(expenseTargetMonth({ openedMonth: "2026-11", expenseDate: "2026-12-01", receipt: true, today })).toBe("2026-12");
  });

  it("goes back to the opened month when the person corrects the date into it", () => {
    const corrected = unmarkReceiptField({ ...draft, expenseDate: "2026-11-30" }, "expenseDate");
    const today = latestToday("2026-11-30", corrected);
    expect(expenseTargetMonth({ openedMonth: "2026-11", expenseDate: corrected.expenseDate, receipt: true, today })).toBe("2026-11");
  });

  it("never moves the day backwards or trusts a broken value", () => {
    expect(latestToday("2026-12-02", draft)).toBe("2026-12-02");
    expect(latestToday("2026-12-02", { receiptToday: "2027-02-30" })).toBe("2026-12-02");
    expect(latestToday("2026-12-02", {})).toBe("2026-12-02");
  });
});

describe("file before upload", () => {
  const photo = (size: number, type = "image/jpeg", name = "zdjecie.jpg") => new File([new Uint8Array(size)], name, { type });
  const shrunk = new File([new Uint8Array(10)], "paragon.jpg", { type: "image/jpeg" });

  it("sends the shrunk photo", async () => {
    expect(await prepareReceiptUpload(photo(9 * 1024 * 1024), async () => shrunk)).toEqual({ file: shrunk });
  });

  it("sends a PDF as it is, up to the limit", async () => {
    const pdf = photo(receiptMaxBytes, "application/pdf", "faktura.pdf");
    const shrink = async () => { throw new Error("must not shrink a PDF"); };
    expect(await prepareReceiptUpload(pdf, shrink)).toEqual({ file: pdf });
    expect(await prepareReceiptUpload(photo(receiptMaxBytes + 1, "application/pdf", "faktura.pdf"), shrink))
      .toEqual({ error: "Plik jest za duży. Maksymalny rozmiar to 5 MB." });
  });

  it("refuses an empty file", async () => {
    expect(await prepareReceiptUpload(photo(0), async () => shrunk)).toEqual({ error: "Plik jest pusty." });
  });

  it("sends the original when the decoder fails and the original fits", async () => {
    const original = photo(receiptMaxBytes);
    expect(await prepareReceiptUpload(original, async () => { throw new Error("decode"); })).toEqual({ file: original });
  });

  it("explains when the decoder fails and the original is too large", async () => {
    expect(await prepareReceiptUpload(photo(receiptMaxBytes + 1), async () => { throw new Error("decode"); }))
      .toEqual({ error: "Nie udało się zmniejszyć zdjęcia, a ma ponad 5 MB. Wybierz mniejsze zdjęcie." });
  });

  it("names an untyped file by its extension", async () => {
    expect(withReceiptType(photo(3, "", "IMG_1.JPG")).type).toBe("image/jpeg");
    expect(withReceiptType(photo(3, "", "faktura.pdf")).type).toBe("application/pdf");
    expect(withReceiptType(photo(3, "", "plik")).type).toBe("");
    const untypedPdf = photo(3, "", "faktura.pdf");
    const result = await prepareReceiptUpload(untypedPdf, async () => { throw new Error("must not shrink a PDF"); });
    expect("file" in result && result.file.type).toBe("application/pdf");
  });
});

describe("photo size before upload", () => {
  it("shrinks the longer side to 2000 px and keeps the proportions", () => {
    expect(scaledSize(4000, 3000, receiptImageMaxSide)).toEqual({ width: 2000, height: 1500 });
    expect(scaledSize(1000, 6000, receiptImageMaxSide)).toEqual({ width: 333, height: 2000 });
    expect(scaledSize(1600, 1200, receiptImageMaxSide)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(10000, 1, receiptImageMaxSide)).toEqual({ width: 2000, height: 1 });
  });
});
