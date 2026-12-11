import { describe, expect, it } from "vitest";
import { transferSuggestion } from "../../src/modules/kitchen/transfer-suggestion";

describe("what Przenieś do zapasów suggests", () => {
  it("starts from the receipt's amount, with a note that says so", () => {
    expect(transferSuggestion({ quantity: null, unit: null, bought: { quantity: 2, unit: "szt" } }))
      .toEqual({ quantity: 2, unit: "szt", note: "z paragonu 2 szt." });
  });

  it("shows both amounts when the receipt differs from the list, without converting units", () => {
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: "szt" } }))
      .toEqual({ quantity: 2, unit: "szt", note: "na liście 1 l · z paragonu 2 szt." });
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: "l" } }))
      .toEqual({ quantity: 2, unit: "l", note: "na liście 1 l · z paragonu 2 l" });
  });

  it("keeps the list's amount and unit when the receipt gave no unit, and says so; never guesses szt.", () => {
    expect(transferSuggestion({ quantity: 1, unit: "l", bought: { quantity: 2, unit: null } }))
      .toEqual({ quantity: 1, unit: "l", note: "na liście 1 l · z paragonu 2 (bez jednostki)" });
    expect(transferSuggestion({ quantity: null, unit: "l", bought: { quantity: 2, unit: null } }))
      .toEqual({ quantity: 1, unit: "l", note: "z paragonu 2 (bez jednostki)" });
    // Neither has a unit: the receipt's amount as it is.
    expect(transferSuggestion({ quantity: null, unit: null, bought: { quantity: 2, unit: null } }))
      .toEqual({ quantity: 2, unit: null, note: "z paragonu 2" });
    expect(transferSuggestion({ quantity: 1, unit: null, bought: { quantity: 2, unit: null } }))
      .toEqual({ quantity: 2, unit: null, note: "na liście 1 · z paragonu 2" });
  });

  it("says the amount once when the list and the receipt agree (a line added from the receipt)", () => {
    expect(transferSuggestion({ quantity: 2, unit: "szt", bought: { quantity: 2, unit: "szt" } }).note).toBe("z paragonu 2 szt.");
  });

  it("falls back to the list's amount, then to 1", () => {
    expect(transferSuggestion({ quantity: 1.5, unit: "kg", bought: null })).toEqual({ quantity: 1.5, unit: "kg", note: "na liście 1,5 kg" });
    expect(transferSuggestion({ quantity: null, unit: "l", bought: null })).toEqual({ quantity: 1, unit: "l", note: null });
    expect(transferSuggestion({ quantity: null, unit: null, bought: null })).toEqual({ quantity: 1, unit: null, note: null });
  });

  it("keeps a weighed product to the gram", () => {
    expect(transferSuggestion({ quantity: 0.5, unit: "kg", bought: { quantity: 0.535, unit: "kg" } }))
      .toMatchObject({ quantity: 0.535, note: "na liście 0,5 kg · z paragonu 0,535 kg" });
  });
});
