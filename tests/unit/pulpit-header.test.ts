import { describe, expect, it } from "vitest";
import { firstName, formatPulpitDay, greeting, warsawHour } from "../../src/app/_pulpit/greeting";

describe("pulpit greeting", () => {
  it("reads the hour in Warsaw, not UTC", () => {
    expect(warsawHour(new Date("2026-12-07T16:30:00Z"))).toBe(17); // winter, UTC+1
    expect(warsawHour(new Date("2026-07-07T16:30:00Z"))).toBe(18); // summer, UTC+2
    expect(warsawHour(new Date("2026-12-31T23:30:00Z"))).toBe(0);
  });

  it("says good morning from 5:00 and good evening from 18:00", () => {
    expect(greeting(new Date("2026-12-07T03:59:00Z"))).toBe("Dobry wieczór"); // 4:59
    expect(greeting(new Date("2026-12-07T04:00:00Z"))).toBe("Dzień dobry"); // 5:00
    expect(greeting(new Date("2026-12-07T16:59:00Z"))).toBe("Dzień dobry"); // 17:59
    expect(greeting(new Date("2026-12-07T17:00:00Z"))).toBe("Dobry wieczór"); // 18:00
    expect(greeting(new Date("2026-07-07T16:00:00Z"))).toBe("Dobry wieczór"); // 18:00 in summer
  });

  it("uses the first name and a spoken date", () => {
    expect(firstName("  Iga Nowak ")).toBe("Iga");
    expect(firstName("")).toBe("");
    expect(formatPulpitDay("2026-12-07")).toBe("poniedziałek, 7 grudnia");
    expect(formatPulpitDay("2027-01-01")).toBe("piątek, 1 stycznia");
  });
});
