import { describe, expect, it } from "vitest";
import { currentMonth, formatAmount, inputAmount, monthSchema, parseAmount } from "../../src/modules/budget/plan";

describe("monthly budget amounts and dates", () => {
  it("parses Polish and decimal-point amounts as exact grosze", () => {
    expect(parseAmount(" 1500,09 ")).toBe(150_009n);
    expect(parseAmount("10.5")).toBe(1_050n);
    expect(parseAmount("0")).toBe(0n);
    expect(parseAmount(inputAmount(99_999_999_999_999n))).toBe(99_999_999_999_999n);
  });

  it.each(["", "-1", "3,1415", "1e2", "1000000000000", "7."])("rejects invalid amount %j", (value) => {
    expect(parseAmount(value)).toBeNull();
  });

  it("formats a deficit below one złoty without dropping the sign", () => {
    expect(formatAmount(-9n)).toMatch(/^−0,09\s*zł$/);
  });

  it("uses the Warsaw calendar for the default month", () => {
    expect(currentMonth(new Date("2026-03-31T22:30:00Z"))).toBe("2026-04");
    expect(monthSchema.safeParse("2026-13").success).toBe(false);
  });
});
