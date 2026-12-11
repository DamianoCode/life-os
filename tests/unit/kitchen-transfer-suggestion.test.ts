import { describe, expect, it } from "vitest";
import { formatExactQuantity } from "../../src/modules/kitchen/ingredients";
import { transferSuggestion } from "../../src/modules/kitchen/transfer-suggestion";

describe("what Przenieś do zapasów suggests", () => {
  it("starts from the receipt's amount, with a note that says so", () => {
    expect(transferSuggestion({ quantity: null, unit: null, bought: { quantity: 2, unit: "szt" } }))
      .toEqual({ quantity: 2, unit: "szt", source: "receipt", note: "z paragonu 2 szt." });
  });

  it("shows both amounts when the receipt differs from the list, without converting units", () => {
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: "szt" } }))
      .toEqual({ quantity: 2, unit: "szt", source: "receipt", note: "na liście 1 l · z paragonu 2 szt." });
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: "l" } }))
      .toMatchObject({ quantity: 2, unit: "l", note: "na liście 1 l · z paragonu 2 l" });
    // A receipt amount without a unit is taken as it is: "2" of milk, not 2 l.
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: null } }))
      .toMatchObject({ quantity: 2, unit: null, note: "na liście 1 l · z paragonu 2" });
  });

  it("says the amount once when the list and the receipt agree (a line added from the receipt)", () => {
    expect(transferSuggestion({ quantity: 2, unit: "szt", bought: { quantity: 2, unit: "szt" } }).note).toBe("z paragonu 2 szt.");
  });

  it("falls back to the list's amount, then to 1", () => {
    expect(transferSuggestion({ quantity: 1.5, unit: "kg", bought: null }))
      .toEqual({ quantity: 1.5, unit: "kg", source: "list", note: "na liście 1,5 kg" });
    expect(transferSuggestion({ quantity: null, unit: "l", bought: null })).toEqual({ quantity: 1, unit: "l", source: "default", note: null });
    expect(transferSuggestion({ quantity: null, unit: null, bought: null })).toEqual({ quantity: 1, unit: null, source: "default", note: null });
  });

  it("keeps a weighed product to the gram", () => {
    expect(transferSuggestion({ quantity: 0.5, unit: "kg", bought: { quantity: 0.535, unit: "kg" } }))
      .toMatchObject({ quantity: 0.535, note: "na liście 0,5 kg · z paragonu 0,535 kg" });
  });
});

describe("formatExactQuantity", () => {
  it("shows up to three decimals and no fractions", () => {
    expect(formatExactQuantity(0.535, "kg")).toBe("0,535 kg");
    expect(formatExactQuantity(0.5, "szt")).toBe("0,5 szt.");
    expect(formatExactQuantity(1234.5, "g")).toBe("1234,5 g");
    expect(formatExactQuantity(2, null)).toBe("2");
    expect(formatExactQuantity(null, "l")).toBe("l");
  });
});
