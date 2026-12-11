import { describe, expect, it } from "vitest";
import { everyLabel, intervalUnit, repeatSummary, timesLabel } from "../../src/app/_calendar/repeat-text";
import { followDay, initialRepeat, ruleOfState } from "../../src/app/_calendar/repeat-state";
import type { RepeatRule } from "../../src/modules/calendar/recurrence";

const rule = (overrides: Partial<RepeatRule> & Pick<RepeatRule, "frequency">): RepeatRule => ({
  interval: 1, weekdays: null, monthlyMode: null, until: null, count: null, ...overrides,
});

describe("repeat summary", () => {
  it("reads like the task asks: every N, which days, the end", () => {
    expect(repeatSummary("2026-12-07", rule({ frequency: "weekly", interval: 2, weekdays: [1, 3], until: "2027-06-30" })))
      .toBe("Co 2 tygodnie: pn, śr · do 30 cze 2027");
    expect(repeatSummary("2026-12-08", rule({ frequency: "daily" }))).toBe("Codziennie");
    expect(repeatSummary("2026-12-08", rule({ frequency: "daily", interval: 3, count: 10 }))).toBe("Co 3 dni · 10 razy");
    expect(repeatSummary("2026-12-15", rule({ frequency: "monthly", monthlyMode: "day", count: 1 }))).toBe("Co miesiąc: 15. dnia · 1 raz");
    expect(repeatSummary("2026-12-08", rule({ frequency: "monthly", interval: 2, monthlyMode: "weekday" }))).toBe("Co 2 miesiące: 2. wtorek");
    expect(repeatSummary("2026-12-25", rule({ frequency: "monthly", monthlyMode: "last_weekday" }))).toBe("Co miesiąc: ostatni piątek");
    expect(repeatSummary("2026-12-30", rule({ frequency: "monthly", monthlyMode: "last_weekday" }))).toBe("Co miesiąc: ostatnia środa");
    expect(repeatSummary("2026-03-15", rule({ frequency: "yearly", interval: 5 }))).toBe("Co 5 lat: 15 marca");
  });

  it("says when months or years are skipped", () => {
    expect(repeatSummary("2027-01-31", rule({ frequency: "monthly", monthlyMode: "day" })))
      .toBe("Co miesiąc: 31. dnia · pomija miesiące bez 31. dnia");
    expect(repeatSummary("2026-12-29", rule({ frequency: "monthly", monthlyMode: "weekday" })))
      .toBe("Co miesiąc: 5. wtorek · pomija miesiące bez 5. wtorku");
    expect(repeatSummary("2028-02-29", rule({ frequency: "yearly" }))).toBe("Co roku: 29 lutego · pomija lata nieprzestępne");
  });

  it("declines units", () => {
    expect([2, 5, 12, 22].map((count) => everyLabel("weekly", count)))
      .toEqual(["Co 2 tygodnie", "Co 5 tygodni", "Co 12 tygodni", "Co 22 tygodnie"]);
    expect([1, 2, 5].map((count) => intervalUnit("monthly", count))).toEqual(["miesiąc", "miesiące", "miesięcy"]);
    expect(everyLabel("yearly", 2)).toBe("Co 2 lata");
    expect(timesLabel(3)).toBe("3 razy");
  });
});

describe("repeat form state", () => {
  it("starts from the saved rule or from the event's weekday", () => {
    expect(initialRepeat(null, "2026-12-08")).toMatchObject({ frequency: "", weekdays: [2], end: "never", count: "10" });
    const saved = rule({ frequency: "weekly", weekdays: [1, 3], count: 4 });
    expect(ruleOfState(initialRepeat(saved, "2026-12-07"))).toEqual(saved);
    expect(ruleOfState(initialRepeat(null, "2026-12-07"))).toBeNull();
  });

  it("moves a lone weekday with the event's day and drops 'last' when it no longer fits", () => {
    const state = { ...initialRepeat(null, "2026-12-08"), frequency: "weekly" as const };
    expect(followDay(state, "2026-12-08", "2026-12-10").weekdays).toEqual([4]);
    expect(followDay({ ...state, weekdays: [1, 2] }, "2026-12-08", "2026-12-10").weekdays).toEqual([1, 2]);
    const last = { ...state, frequency: "monthly" as const, monthlyMode: "last_weekday" as const };
    expect(followDay(last, "2026-12-29", "2026-12-08").monthlyMode).toBe("weekday");
  });
});
