import { describe, expect, it } from "vitest";
import { nearDayLabel } from "../../src/app/_calendar/calendar-text";

describe("nearDayLabel", () => {
  it("names today and tomorrow, and other days by weekday and date", () => {
    expect(nearDayLabel("2026-12-08", "2026-12-08")).toBe("Dziś");
    expect(nearDayLabel("2026-12-09", "2026-12-08")).toBe("Jutro");
    expect(nearDayLabel("2026-12-10", "2026-12-08")).toBe("Czwartek, 10 grudnia");
  });

  it("works across a month and a year boundary", () => {
    expect(nearDayLabel("2027-01-01", "2026-12-31")).toBe("Jutro");
    expect(nearDayLabel("2027-01-02", "2026-12-31")).toBe("Sobota, 2 stycznia");
  });
});
