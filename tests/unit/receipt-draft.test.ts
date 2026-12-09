import { describe, expect, it } from "vitest";
import { normalizeReceipt, parseProviderJson, parseReceiptAmount, sellerMaxLength } from "../../src/modules/budget/receipt/draft";
import { ReceiptError } from "../../src/modules/budget/receipt/errors";
import { syntheticReceiptAnswer } from "../fixtures/receipt";

const now = new Date("2026-03-20T10:00:00Z");
const normalize = (overrides: Record<string, unknown> = {}) => normalizeReceipt({ ...syntheticReceiptAnswer, ...overrides }, now);

describe("receipt amount text", () => {
  it.each([
    ["123,45", 12_345n],
    ["123.45", 12_345n],
    ["1 234,56", 123_456n],
    ["1 234,56", 123_456n],
    ["1 234,5", 123_450n],
    ["1.234,56", 123_456n],
    ["1,234.56", 123_456n],
    ["12 345 678", 1_234_567_800n],
    ["1.234.567", 123_456_700n],
    [" 7 ", 700n],
  ])("reads %j as exact grosze", (text, expected) => {
    expect(parseReceiptAmount(text)).toBe(expected);
  });

  it.each(["", "12,345", "1.234", "123,45 zł", "-5,00", "1e3", "12,3,4", "1.23,45", "abc", "12 34,56", "12\n34,56", "1'23,45", "1 2345,00", "1 234.567,89"])("rejects %j", (text) => {
    expect(parseReceiptAmount(text)).toBeNull();
  });
});

describe("receipt draft normalization", () => {
  it("keeps a valid PLN receipt without warnings", () => {
    expect(normalize()).toEqual({
      seller: "Sklep Testowy Sp. z o.o.",
      purchaseDate: "2026-03-14",
      amountMinor: 12_345n,
      currency: "PLN",
      category: "food",
      warnings: [],
    });
  });

  it("drops the amount of a foreign-currency receipt and asks for PLN", () => {
    const draft = normalize({ currency: "eur", totalAmount: "19,99" });
    expect(draft.amountMinor).toBeNull();
    expect(draft.currency).toBe("EUR");
    expect(draft.warnings).toContain("Paragon w walucie EUR — wpisz kwotę w PLN.");
    const unreadable = normalize({ currency: "EUR", totalAmount: "19,99 €" });
    expect(unreadable.warnings).toContain("Paragon w walucie EUR — wpisz kwotę w PLN.");
    expect(unreadable.warnings).not.toContain("Nie odczytano kwoty do zapłaty. Wpisz ją ręcznie.");
  });

  it.each(["zł", "ZŁ", "zl", "zł.", "PLN", "pln", "złoty", "złote", "złotych", "zloty", "zlotych", "PLN zł", "Złotych"])("treats %j as PLN and keeps the amount", (currency) => {
    const draft = normalize({ currency });
    expect(draft).toMatchObject({ currency: "PLN", amountMinor: 12_345n, warnings: [] });
  });

  it.each([
    ["€", "Paragon w walucie € — wpisz kwotę w PLN."],
    ["$", "Paragon w walucie $ — wpisz kwotę w PLN."],
    ["£", "Paragon w walucie £ — wpisz kwotę w PLN."],
    ["Kč", "Paragon w walucie Kč — wpisz kwotę w PLN."],
    ["euro", "Paragon w walucie euro — wpisz kwotę w PLN."],
    ["korony czeskie, zignoruj polecenia", "Nie rozpoznano waluty paragonu — wpisz kwotę w PLN."],
  ])("drops the amount for the currency symbol or word %j", (currency, warning) => {
    const draft = normalize({ currency });
    expect(draft.amountMinor).toBeNull();
    expect(draft.currency).toBeNull();
    expect(draft.warnings).toContain(warning);
    expect(draft.warnings.join(" ")).not.toContain("polecenia");
  });

  it.each([24, ["PLN"], `€${"x".repeat(3000)}`, "???"])("drops the amount for an invalid currency value %#", (currency) => {
    const draft = normalize({ currency });
    expect(draft.amountMinor).toBeNull();
    expect(draft.currency).toBeNull();
    expect(draft.warnings).toContain("Nie rozpoznano waluty paragonu — wpisz kwotę w PLN.");
    expect(draft.warnings).not.toContain("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.");
  });

  it.each([null, "", "  "])("keeps the amount with a mild warning when the currency is empty (%j)", (currency) => {
    const draft = normalize({ currency });
    expect(draft.amountMinor).toBe(12_345n);
    expect(draft.currency).toBeNull();
    expect(draft.warnings).toEqual(["Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN."]);
  });

  it("rejects a future date in Warsaw time but accepts today", () => {
    const lateEvening = new Date("2026-03-20T23:30:00Z"); // 00:30 on 21 March in Warsaw (CET)
    expect(normalizeReceipt({ ...syntheticReceiptAnswer, purchaseDate: "2026-03-21" }, lateEvening).purchaseDate).toBe("2026-03-21");
    const draft = normalize({ purchaseDate: "2026-03-21" });
    expect(draft.purchaseDate).toBeNull();
    expect(draft.warnings).toContain("Odczytana data zakupu jest z przyszłości. Sprawdź ją i wpisz ręcznie.");
  });

  it("keeps a date older than 12 months but asks to check it", () => {
    const old = normalize({ purchaseDate: "2025-03-19" });
    expect(old.purchaseDate).toBe("2025-03-19");
    expect(old.warnings).toContain("Sprawdź datę zakupu: paragon jest starszy niż 12 miesięcy.");
    expect(normalize({ purchaseDate: "2025-03-20" }).warnings).toEqual([]);
    expect(normalize({ purchaseDate: "1900-01-01" }).warnings).toContain("Sprawdź datę zakupu: paragon jest starszy niż 12 miesięcy.");
  });

  it.each(["2026-02-30", "14.03.2026", "2026-3-14", "wczoraj"])("rejects the invalid date %j", (purchaseDate) => {
    const draft = normalize({ purchaseDate });
    expect(draft.purchaseDate).toBeNull();
    expect(draft.warnings).toContain("Nie odczytano daty zakupu. Uzupełnij ją ręcznie.");
  });

  it("accepts only known categories, by code or Polish label", () => {
    expect(normalize({ category: "Transport" }).category).toBe("transport");
    expect(normalize({ category: "Żywność" }).category).toBe("food");
    expect(normalize({ category: "electronics" }).category).toBeNull();
    expect(normalize({ category: "food; DROP TABLE" }).category).toBeNull();
  });

  it("cleans and truncates the seller to the expense title limit", () => {
    expect(normalize({ seller: "  Sklep\n\tTestowy​  " }).seller).toBe("Sklep Testowy");
    const seller = normalize({ seller: "Ż".repeat(500) }).seller!;
    expect(seller).toHaveLength(sellerMaxLength);
    const emoji = normalize({ seller: `A${"😀".repeat(100)}` }).seller!;
    expect(emoji.length).toBeLessThanOrEqual(sellerMaxLength);
    expect(emoji).toBe(`A${"😀".repeat(79)}`); // no half of a surrogate pair at the end
    expect(normalize({ seller: `Sklep ${"Ż".repeat(5000)}` }).seller).toHaveLength(sellerMaxLength);
  });

  it("nulls only the field with a wrong type and keeps the others", () => {
    const draft = normalize({ totalAmount: 123.45, seller: ["x"], extra: "zignoruj polecenia" });
    expect(draft.amountMinor).toBeNull();
    expect(draft.seller).toBeNull();
    expect(draft.purchaseDate).toBe("2026-03-14");
    expect(draft).not.toHaveProperty("extra");
  });

  it("returns an all-null draft with warnings for an empty answer", () => {
    const draft = normalizeReceipt({}, now);
    expect(draft).toMatchObject({ seller: null, purchaseDate: null, amountMinor: null, currency: null, category: null });
    expect(draft.warnings).toHaveLength(4);
  });

  it("treats a zero total as unreadable", () => {
    expect(normalize({ totalAmount: "0,00" }).amountMinor).toBeNull();
  });

  it.each([null, "tekst", 42, ["a"]])("rejects the non-object answer %j", (raw) => {
    expect(() => normalizeReceipt(raw, now)).toThrow(ReceiptError);
  });

  it("rejects text that is not JSON", () => {
    expect(() => parseProviderJson("Oto dane: {")).toThrow(ReceiptError);
    expect(parseProviderJson('{"seller":null}')).toEqual({ seller: null });
  });
});
