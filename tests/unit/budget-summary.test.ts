import { describe, expect, it } from "vitest";
import { barShare, goalForecast, monthProgress, planBalance, planBalanceLabel, shiftMonth } from "../../src/modules/budget/summary";

describe("budget month summary", () => {
  it("counts the plan balance with former members and planned savings", () => {
    expect(planBalance({ contributions: [240_000n, 220_000n], limits: [437_000n], plannedSavings: 75_000n })).toBe(-52_000n);
    expect(planBalance({ contributions: [100n, null], limits: [50n], plannedSavings: 0n })).toBeNull();
    expect(planBalanceLabel(-1n)).toBe("Planowany niedobór");
    expect(planBalanceLabel(0n)).toBe("Plan zrównoważony");
  });

  it("knows the days left including today", () => {
    expect(monthProgress("2026-12", "2026-12-04")).toEqual({ phase: "current", days: 31, daysLeft: 28 });
    expect(monthProgress("2026-12", "2026-12-31").daysLeft).toBe(1);
    expect(monthProgress("2026-11", "2026-12-04")).toMatchObject({ phase: "past", daysLeft: 0 });
    expect(monthProgress("2027-02", "2026-12-04")).toMatchObject({ phase: "future", days: 28 });
  });

  it("clamps bar shares", () => {
    expect(barShare(50n, 200n)).toBe(25);
    expect(barShare(300n, 200n)).toBe(100);
    expect(barShare(-10n, 200n)).toBe(0);
    expect(barShare(10n, 0n)).toBe(100);
    expect(barShare(0n, 0n)).toBe(0);
  });

  it("shifts months across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("forecasts the month a goal is reached, counting the chosen month", () => {
    expect(goalForecast(250_000n, 30_000n, "2026-12")).toBe("2027-08");
    expect(goalForecast(30_000n, 30_000n, "2026-12")).toBe("2026-12");
    expect(goalForecast(0n, 30_000n, "2026-12")).toBeNull();
    expect(goalForecast(100n, 0n, "2026-12")).toBeNull();
    expect(goalForecast(30_001n, 30_000n, "2026-12")).toBe("2027-01");
  });
});
