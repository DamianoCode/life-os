import { describe, expect, it } from "vitest";
import { matchesFilter, matchesRefundFilter, netAmount, parseExpenseFilter } from "../../src/app/budzet/expense-filter";

const purchase = (payerName: string | null, goalTitle: string | null = null) => ({ payerName, goalTitle });

describe("expense list filters", () => {
  it("keeps a member called \"pula\" apart from the shared pool", () => {
    expect(parseExpenseFilter("pula")).toEqual({ kind: "pool" });
    expect(parseExpenseFilter("osoba:pula")).toEqual({ kind: "payer", name: "pula" });
    expect(parseExpenseFilter("cel")).toEqual({ kind: "goal" });
    expect(parseExpenseFilter(undefined)).toEqual({ kind: "all" });
  });

  it("separates pool purchases from purchases paid from a goal", () => {
    expect(matchesFilter(purchase(null), { kind: "pool" })).toBe(true);
    expect(matchesFilter(purchase(null, "Wyjazd"), { kind: "pool" })).toBe(false);
    expect(matchesFilter(purchase(null, "Wyjazd"), { kind: "goal" })).toBe(true);
    expect(matchesFilter(purchase("Anna"), { kind: "payer", name: "Anna" })).toBe(true);
    expect(matchesFilter(purchase("Anna"), { kind: "payer", name: "Bartek" })).toBe(false);
  });

  it("filters refunds of earlier purchases by payer", () => {
    expect(matchesRefundFilter({ payerName: "Anna" }, { kind: "payer", name: "Bartek" })).toBe(false);
    expect(matchesRefundFilter({ payerName: "Anna" }, { kind: "payer", name: "Anna" })).toBe(true);
    expect(matchesRefundFilter({ payerName: null }, { kind: "pool" })).toBe(true);
    expect(matchesRefundFilter({ payerName: "Anna" }, { kind: "all" })).toBe(true);
  });

  it("counts refunded and cancelled purchases at their net cost", () => {
    expect(netAmount({ amountMinor: 10_000n, adjustments: [] })).toBe(10_000n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "refund", amountMinor: 10_000n }] })).toBe(0n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "refund", amountMinor: 4_000n }] })).toBe(6_000n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "cancellation", amountMinor: 10_000n }] })).toBe(0n);
  });
});
