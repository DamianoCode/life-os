import { describe, expect, it } from "vitest";
import { parseWeekParam, shiftWeek, weekDays, weekOf, weekRange } from "../../src/modules/meal-plan/week";

describe("weekOf", () => {
  it("gives the Monday-start ISO week of a day", () => {
    expect(weekOf("2026-12-07")).toBe("2026-W50");
    expect(weekOf("2026-12-08")).toBe("2026-W50");
    expect(weekOf("2026-12-13")).toBe("2026-W50");
    expect(weekOf("2026-12-14")).toBe("2026-W51");
  });

  it("uses the ISO week-year around New Year (2026 has 53 weeks)", () => {
    expect(weekOf("2026-12-27")).toBe("2026-W52");
    for (const day of ["2026-12-28", "2026-12-31", "2027-01-01", "2027-01-03"]) expect(weekOf(day)).toBe("2026-W53");
    expect(weekOf("2027-01-04")).toBe("2027-W01");
  });

  it("puts late-December days into week 1 of the next year when Thursday is in January", () => {
    expect(weekOf("2024-12-30")).toBe("2025-W01");
    expect(weekOf("2025-12-29")).toBe("2026-W01");
    expect(weekOf("2026-01-01")).toBe("2026-W01");
  });

  it("handles 2020-W53 and the leap day", () => {
    expect(weekOf("2020-12-31")).toBe("2020-W53");
    expect(weekOf("2021-01-03")).toBe("2020-W53");
    expect(weekOf("2021-01-04")).toBe("2021-W01");
    expect(weekOf("2024-02-29")).toBe("2024-W09");
  });

  it("rejects an invalid day", () => {
    expect(() => weekOf("2026-02-30")).toThrow(RangeError);
    expect(() => weekOf("2026-1-1")).toThrow(RangeError);
  });
});

describe("weekDays and weekRange", () => {
  it("lists Monday to Sunday", () => {
    expect(weekDays("2026-W50")).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13",
    ]);
    expect(weekRange("2026-W50")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("crosses the year in week 53 and week 1", () => {
    expect(weekDays("2026-W53")).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(weekRange("2020-W53")).toEqual({ from: "2020-12-28", to: "2021-01-03" });
    expect(weekRange("2025-W01")).toEqual({ from: "2024-12-30", to: "2025-01-05" });
    expect(weekRange("2027-W01")).toEqual({ from: "2027-01-04", to: "2027-01-10" });
  });

  it("includes the leap day", () => {
    expect(weekDays("2024-W09")).toContain("2024-02-29");
    expect(weekRange("2024-W09")).toEqual({ from: "2024-02-26", to: "2024-03-03" });
  });

  it("round-trips with weekOf for every day of a week", () => {
    for (const week of ["2020-W53", "2024-W09", "2026-W01", "2026-W53", "2027-W52"]) {
      for (const day of weekDays(week)) expect(weekOf(day)).toBe(week);
    }
  });

  it("rejects invalid weeks", () => {
    for (const week of ["2026-W00", "2026-W54", "2027-W53", "2025-W53", "2026-W5", "2026W50", "2026-w50", " 2026-W50", "2026-W50x", ""]) {
      expect(() => weekDays(week), week).toThrow(RangeError);
      expect(() => weekRange(week), week).toThrow(RangeError);
    }
  });
});

describe("shiftWeek", () => {
  it("moves forward and back within a year", () => {
    expect(shiftWeek("2026-W50", 1)).toBe("2026-W51");
    expect(shiftWeek("2026-W50", -1)).toBe("2026-W49");
    expect(shiftWeek("2026-W50", 0)).toBe("2026-W50");
  });

  it("crosses years, including 53-week years", () => {
    expect(shiftWeek("2026-W52", 1)).toBe("2026-W53");
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(shiftWeek("2027-W01", -1)).toBe("2026-W53");
    expect(shiftWeek("2027-W52", 1)).toBe("2028-W01");
    expect(shiftWeek("2028-W01", -1)).toBe("2027-W52");
    expect(shiftWeek("2026-W50", 52)).toBe("2027-W49");
    expect(shiftWeek("2026-W01", -1)).toBe("2025-W52");
  });

  it("rejects an invalid week or a fractional shift", () => {
    expect(() => shiftWeek("2027-W53", 1)).toThrow(RangeError);
    expect(() => shiftWeek("2026-W50", 0.5)).toThrow(RangeError);
  });
});

describe("parseWeekParam", () => {
  const today = "2026-12-08";

  it("keeps a valid week", () => {
    expect(parseWeekParam("2026-W53", today)).toBe("2026-W53");
    expect(parseWeekParam("2020-W01", today)).toBe("2020-W01");
  });

  it("falls back to the week of today", () => {
    for (const value of [undefined, null, "", "2026-W54", "2027-W53", "2026-W00", "2026-50", ["2026-W51"], 50, {}]) {
      expect(parseWeekParam(value, today)).toBe("2026-W50");
    }
    expect(parseWeekParam(undefined, "2027-01-02")).toBe("2026-W53");
  });
});
