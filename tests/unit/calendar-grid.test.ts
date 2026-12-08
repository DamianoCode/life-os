import { describe, expect, it } from "vitest";
import {
  agendaRange, daysBetween, monthGrid, monthGridDays, parseCalendarView, parseMonthParam, weekRangeOf,
} from "../../src/modules/calendar/grid";

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

describe("parseMonthParam", () => {
  it("keeps a valid month", () => {
    expect(parseMonthParam("2026-12", "2026-07-15")).toBe("2026-12");
    expect(parseMonthParam("2000-01", "2026-07-15")).toBe("2000-01");
    expect(parseMonthParam("2100-12", "2026-07-15")).toBe("2100-12");
  });

  it("falls back to the month of today for anything else", () => {
    for (const value of [undefined, null, 202612, "", "2026-13", "2026-00", "2026-1", "26-12", "1999-12", "2101-01",
      "2026-12-01", " 2026-12", ["2026-12"]]) {
      expect(parseMonthParam(value, "2026-07-15")).toBe("2026-07");
    }
  });
});

describe("parseCalendarView", () => {
  it("accepts the three views and defaults to the month", () => {
    expect(parseCalendarView("miesiac")).toBe("miesiac");
    expect(parseCalendarView("tydzien")).toBe("tydzien");
    expect(parseCalendarView("agenda")).toBe("agenda");
    for (const value of [undefined, "", "week", "Agenda", ["agenda"], 1]) expect(parseCalendarView(value)).toBe("miesiac");
  });
});

describe("monthGrid", () => {
  it("always has 42 consecutive days starting on a Monday", () => {
    for (const month of ["2026-02", "2026-06", "2027-02", "2028-02", "2026-12", "2027-01"]) {
      const { days, from, to } = monthGrid(month);
      expect(days).toHaveLength(monthGridDays);
      expect(weekday(from)).toBe(1);
      expect(weekday(to)).toBe(0);
      expect(days[0].date).toBe(from);
      expect(days[41].date).toBe(to);
      expect(days.map(({ date }) => date)).toEqual(daysBetween({ from, to }));
    }
  });

  it("starts on the 1st itself when the month begins on Monday", () => {
    const { days, from, to } = monthGrid("2026-06"); // 2026-06-01 is a Monday
    expect(from).toBe("2026-06-01");
    expect(to).toBe("2026-07-12");
    expect(days.filter((day) => day.inMonth)).toHaveLength(30);
    expect(days.slice(30).every((day) => !day.inMonth)).toBe(true);
  });

  it("starts six days back when the month begins on Sunday", () => {
    const { days, from } = monthGrid("2026-03"); // 2026-03-01 is a Sunday
    expect(from).toBe("2026-02-23");
    expect(days.slice(0, 6).every((day) => !day.inMonth)).toBe(true);
    expect(days[6]).toEqual({ date: "2026-03-01", inMonth: true });
    expect(days.filter((day) => day.inMonth)).toHaveLength(31);
  });

  it("handles February in non-leap and leap years", () => {
    const nonLeap = monthGrid("2027-02"); // starts Monday, 28 days
    expect(nonLeap.from).toBe("2027-02-01");
    expect(nonLeap.days.filter((day) => day.inMonth)).toHaveLength(28);
    expect(nonLeap.days[27].date).toBe("2027-02-28");
    expect(nonLeap.days[28]).toEqual({ date: "2027-03-01", inMonth: false });

    const leap = monthGrid("2028-02"); // starts Tuesday, 29 days
    expect(leap.from).toBe("2028-01-31");
    expect(leap.days.filter((day) => day.inMonth)).toHaveLength(29);
    expect(leap.days.some((day) => day.date === "2028-02-29" && day.inMonth)).toBe(true);
    expect(leap.to).toBe("2028-03-12");
  });

  it("crosses the year boundary for December and January", () => {
    const december = monthGrid("2026-12"); // starts Tuesday
    expect(december.from).toBe("2026-11-30");
    expect(december.to).toBe("2027-01-10");
    expect(december.days.find((day) => day.date === "2027-01-01")?.inMonth).toBe(false);

    const january = monthGrid("2027-01"); // starts Friday
    expect(january.from).toBe("2026-12-28");
    expect(january.days[0].inMonth).toBe(false);
    expect(january.days[4]).toEqual({ date: "2027-01-01", inMonth: true });
    expect(january.to).toBe("2027-02-07");
  });

  it("rejects a malformed month", () => {
    expect(() => monthGrid("2026-13")).toThrow(RangeError);
    expect(() => monthGrid("2026-1")).toThrow(RangeError);
  });
});

describe("agendaRange", () => {
  it("covers 14 days from today by default", () => {
    expect(agendaRange("2026-12-08")).toEqual({ from: "2026-12-08", to: "2026-12-21" });
  });

  it("takes a custom length and crosses years", () => {
    expect(agendaRange("2026-12-25", 10)).toEqual({ from: "2026-12-25", to: "2027-01-03" });
    expect(agendaRange("2026-12-25", 1)).toEqual({ from: "2026-12-25", to: "2026-12-25" });
  });

  it("rejects bad input", () => {
    expect(() => agendaRange("2026-12-08", 0)).toThrow(RangeError);
    expect(() => agendaRange("2026-02-30")).toThrow(RangeError);
  });
});

describe("weekRangeOf", () => {
  it("gives Monday to Sunday of the day's week", () => {
    expect(weekRangeOf("2026-12-08")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRangeOf("2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRangeOf("2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRangeOf("2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
});

describe("daysBetween", () => {
  it("lists days inclusively and is empty for a reversed range", () => {
    expect(daysBetween({ from: "2028-02-28", to: "2028-03-01" })).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(daysBetween({ from: "2026-12-09", to: "2026-12-08" })).toEqual([]);
  });
});
