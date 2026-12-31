import { describe, expect, it } from "vitest";
import { nearDayLabel } from "../../src/app/_calendar/calendar-text";
import { entryMeta } from "../../src/app/_calendar/calendar-views";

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

describe("entryMeta", () => {
  it("says the date of food once, also when it has passed", () => {
    const yogurt = (date: string) => entryMeta({
      kind: "expiry", id: "yogurt", date, time: null, title: "jogurt", href: "/zapasy", private: false, quantity: 3, unit: "szt",
    }, "2026-12-31")?.replace(/\s/g, " ");
    expect(yogurt("2026-12-29")).toBe("3 szt. · po terminie 2 dni");
    expect(yogurt("2026-12-31")).toBe("3 szt. · termin dziś");
    expect(yogurt("2027-01-01")).toBe("3 szt. · termin jutro");
  });
});
