import { describe, expect, it } from "vitest";
import { formatMonthName } from "../../src/modules/budget/plan";
import type { BudgetPlan } from "../../src/modules/budget/service";
import { barShare, budgetOverview, goalForecast, monthProgress, monthsOfYear, planBalance, planBalanceLabel, shiftMonth } from "../../src/modules/budget/summary";

describe("budget month summary", () => {
  it("derives net expenses, plan totals and available cash for a saved budget", () => {
    const purchase = {
      id: "food-1", category: "food", title: "Zakupy", amountMinor: 25_000n, expenseDate: "2026-12-01",
      payerId: "active", payerName: "Iga", goalTitle: null,
    } as const;
    const refund = {
      id: "refund-1", expenseId: purchase.id, title: purchase.title, category: purchase.category,
      expenseDate: purchase.expenseDate, payerId: purchase.payerId, payerName: purchase.payerName,
      amountMinor: 2_500n, kind: "refund", date: "2026-12-04", reason: null,
    } as const;
    const budget = {
      revision: 1,
      limits: [{ category: "food", amount: 80_000n }, { category: "bills", amount: 30_000n }],
      contributions: [{ userId: "active", name: "Iga", amount: 100_000n }],
      formerContributions: [{
        householdId: "home", month: "2026-12-01", participantUserId: "former",
        participantName: "Olek", plannedMinor: 45_000n,
      }],
      expenses: [{ ...purchase, adjustments: [refund] }],
      monthAdjustments: [refund],
      pool: { balance: 50_000n, monthContributions: 35_000n },
      trend: null,
      savings: [
        { id: "goal-1", title: "Wyjazd", targetMinor: 80_000n, reservedMinor: 10_000n, plannedMinor: 15_000n },
        { id: "goal-2", title: "Meble", targetMinor: 65_000n, reservedMinor: 5_000n, plannedMinor: 5_000n },
      ],
    } satisfies BudgetPlan;

    expect(budgetOverview(budget)).toEqual({
      totals: {
        comparison: [
          { category: "food", limit: 80_000n, spent: 22_500n },
          { category: "bills", limit: 30_000n, spent: 0n },
        ],
        totalSpent: 22_500n,
        totalLimit: 110_000n,
        totalAdjusted: 2_500n,
      },
      reservedMinor: 15_000n,
      plannedSavingsMinor: 20_000n,
      plannedContributionsMinor: 145_000n,
      planBalanceMinor: 15_000n,
      availableMinor: 35_000n,
      payers: [{ userId: "active", name: "Iga" }],
    });
  });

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

describe("months to choose from", () => {
  it("lists the whole year of the given month, from January", () => {
    const months = monthsOfYear("2027-08");
    expect(months).toHaveLength(12);
    expect([months[0], months[8], months[11]]).toEqual(["2027-01", "2027-09", "2027-12"]);
  });

  it("names a month in Polish without its year", () => {
    expect(["2026-01", "2026-10", "2026-12"].map(formatMonthName)).toEqual(["styczeń", "październik", "grudzień"]);
  });
});
