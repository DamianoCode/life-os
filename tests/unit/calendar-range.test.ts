import { describe, expect, it } from "vitest";
import { validateCalendarRange } from "../../src/modules/calendar/range";

describe("calendar range", () => {
  it.each([
    ["2000-01-01", "2000-01-01"],
    ["2024-02-29", "2024-02-29"],
    ["2025-12-15", "2026-01-25"],
    ["2100-12-31", "2100-12-31"],
  ])("accepts %s through %s", (from, to) => {
    expect(() => validateCalendarRange(from, to)).not.toThrow();
  });

  it.each([
    ["1999-12-31", "2000-01-01"],
    ["2100-12-31", "2101-01-01"],
    ["2026-01-10", "2026-01-09"],
    ["2025-12-15", "2026-01-26"],
    ["2026-02-29", "2026-03-01"],
    ["2100-02-29", "2100-03-01"],
    ["2026-02-01", "2026-02-30"],
    ["2026-2-01", "2026-02-02"],
    ["2026-02-01", "2026-02-02T00:00:00Z"],
  ])("rejects %s through %s", (from, to) => {
    expect(() => validateCalendarRange(from, to)).toThrow(RangeError);
  });
});
