import { describe, expect, it } from "vitest";
import { matchesFilter, matchesRefundFilter, netAmount, parseExpenseFilter } from "../../src/app/budzet/expense-filter";
import { initials, personColor } from "../../src/app/person";

const purchase = (payerId: string | null, goalTitle: string | null = null) => ({ payerId, goalTitle });

describe("expense list filters", () => {
  it("reads people by id and keeps the pool and goals apart", () => {
    expect(parseExpenseFilter("pula")).toEqual({ kind: "pool" });
    expect(parseExpenseFilter("osoba:pula")).toEqual({ kind: "payer", id: "pula" });
    expect(parseExpenseFilter("cel")).toEqual({ kind: "goal" });
    expect(parseExpenseFilter(undefined)).toEqual({ kind: "all" });
  });

  it("tells two members with the same name apart by id", () => {
    expect(matchesFilter(purchase("u-anna-1"), { kind: "payer", id: "u-anna-1" })).toBe(true);
    expect(matchesFilter(purchase("u-anna-2"), { kind: "payer", id: "u-anna-1" })).toBe(false);
  });

  it("separates pool purchases from purchases paid from a goal", () => {
    expect(matchesFilter(purchase(null), { kind: "pool" })).toBe(true);
    expect(matchesFilter(purchase(null, "Wyjazd"), { kind: "pool" })).toBe(false);
    expect(matchesFilter(purchase(null, "Wyjazd"), { kind: "goal" })).toBe(true);
  });

  it("filters refunds of earlier purchases by payer", () => {
    expect(matchesRefundFilter({ payerId: "a" }, { kind: "payer", id: "b" })).toBe(false);
    expect(matchesRefundFilter({ payerId: "a" }, { kind: "payer", id: "a" })).toBe(true);
    expect(matchesRefundFilter({ payerId: null }, { kind: "pool" })).toBe(true);
    expect(matchesRefundFilter({ payerId: "a" }, { kind: "all" })).toBe(true);
  });

  it("counts refunded and cancelled purchases at their net cost", () => {
    expect(netAmount({ amountMinor: 10_000n, adjustments: [] })).toBe(10_000n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "refund", amountMinor: 10_000n }] })).toBe(0n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "refund", amountMinor: 4_000n }] })).toBe(6_000n);
    expect(netAmount({ amountMinor: 10_000n, adjustments: [{ kind: "cancellation", amountMinor: 10_000n }] })).toBe(0n);
  });
});

describe("person identity", () => {
  it("uses the first and last initial", () => {
    expect(initials("Anna Kowalska")).toBe("AK");
    expect(initials("  bartek ")).toBe("B");
    expect(initials("Łucja Maria Żak")).toBe("ŁŻ");
    expect(initials("")).toBe("?");
  });

  it("gives each person a stable colour slot, also with identical names", () => {
    const people = [{ userId: "a", name: "Anna Test" }, { userId: "b", name: "Anna Test" }];
    expect(personColor(people, "a")).toBe("0");
    expect(personColor(people, "b")).toBe("1");
    expect(personColor(people, "x")).toBe("none");
    expect(personColor(people, null)).toBe("none");
  });
});
