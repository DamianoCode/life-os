import { describe, expect, it } from "vitest";
import { currentMonthInWarsaw, todayInWarsaw } from "../../src/lib/warsaw-date";

describe("Warsaw calendar day", () => {
  it("rolls over to the next year in Warsaw before UTC midnight", () => {
    expect(todayInWarsaw(new Date("2026-12-31T22:59:59Z"))).toBe("2026-12-31");
    expect(todayInWarsaw(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
    expect(todayInWarsaw(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(currentMonthInWarsaw(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01");
  });

  it("uses the summer offset (UTC+2) after the spring DST change", () => {
    expect(todayInWarsaw(new Date("2026-06-15T21:59:00Z"))).toBe("2026-06-15");
    expect(todayInWarsaw(new Date("2026-06-15T22:00:00Z"))).toBe("2026-06-16");
  });

  it("stays on the same day just after UTC midnight", () => {
    expect(todayInWarsaw(new Date("2027-01-01T00:30:00Z"))).toBe("2027-01-01");
  });
});
