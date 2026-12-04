import { describe, expect, it } from "vitest";
import { expenseTrendMonths } from "../../src/modules/budget/trend-period";

describe("six-month expense trend period", () => {
  it("ends with the chosen past month", () => {
    expect(expenseTrendMonths("2026-09", "2026-12"))
      .toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
  });

  it("stops at the current month when a future plan is open", () => {
    expect(expenseTrendMonths("2027-03", "2026-12"))
      .toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  });

  it("crosses from December to January", () => {
    expect(expenseTrendMonths("2026-02", "2026-02"))
      .toEqual(["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(expenseTrendMonths("2026-01", "2026-12"))
      .toEqual(["2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01"]);
  });

  it("keeps four-digit years at the lower calendar bound", () => {
    expect(expenseTrendMonths("1000-03", "2026-12")).toEqual(["0999-10", "0999-11", "0999-12", "1000-01", "1000-02", "1000-03"]);
  });
});
