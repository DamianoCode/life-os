import { describe, expect, it } from "vitest";
import { taskRepeatLabel, taskRepeatSummary } from "../../src/app/_tasks/repeat-text";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import type { RepeatRule } from "../../src/modules/calendar/recurrence";
import {
  addInterval, dayAfterCompletion, dayAfterSkip, firstDay, forecastDays, repeatFrom, repeatToken, type TaskSeriesRule,
} from "../../src/modules/tasks/repeat";
import { taskRepeatErrors, taskRepeatInput } from "../../src/modules/tasks/repeat-form";
import { newTaskSchema } from "../../src/modules/tasks/validation";

const rule = (change: Partial<RepeatRule>): RepeatRule =>
  ({ frequency: "daily", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null, ...change });
const calendar = (startDay: string, change: Partial<RepeatRule>): TaskSeriesRule => ({ mode: "calendar", startDay, rule: rule(change) });
const on = (day: string, plannedFor = day) => ({ seriesDay: day, plannedFor });
// 2026-12-08 is a Tuesday.
const tuesdays = calendar("2026-12-08", { frequency: "weekly", weekdays: [2] });

describe("the next day by the calendar", () => {
  it("is the next day of the rule, whether done on time or before it", () => {
    expect(dayAfterCompletion(tuesdays, on("2026-12-08"), "2026-12-08")).toBe("2026-12-15");
    expect(dayAfterCompletion(tuesdays, on("2026-12-15"), "2026-12-11")).toBe("2026-12-22");
  });

  it("skips missed days instead of piling them up, and may be today", () => {
    expect(dayAfterCompletion(tuesdays, on("2026-12-08"), "2026-12-30")).toBe("2027-01-05");
    expect(dayAfterCompletion(tuesdays, on("2026-12-08"), "2026-12-29")).toBe("2026-12-29");
  });

  it("keeps the rhythm after a single occurrence was moved", () => {
    expect(dayAfterCompletion(tuesdays, on("2026-12-15", "2026-12-12"), "2026-12-12")).toBe("2026-12-22");
    expect(dayAfterCompletion(tuesdays, on("2026-12-15", "2026-12-17"), "2026-12-17")).toBe("2026-12-22");
    // Moved past the next rule day and done early: not the day before the one it was moved to.
    expect(dayAfterCompletion(tuesdays, on("2026-12-08", "2026-12-16"), "2026-12-14")).toBe("2026-12-22");
  });

  it("works from the rule day when an older version cleared the planned day", () => {
    expect(dayAfterCompletion(tuesdays, { seriesDay: "2026-12-08", plannedFor: null }, "2026-12-08")).toBe("2026-12-15");
  });

  it("handles several weekdays every two weeks", () => {
    const series = calendar("2026-12-07", { frequency: "weekly", interval: 2, weekdays: [1, 4] });
    expect(dayAfterCompletion(series, on("2026-12-07"), "2026-12-07")).toBe("2026-12-10");
    expect(dayAfterCompletion(series, on("2026-12-10"), "2026-12-10")).toBe("2026-12-21");
  });

  it("skips months without the day and years without 29 February", () => {
    const monthEnd = calendar("2027-01-31", { frequency: "monthly", monthlyMode: "day" });
    expect(dayAfterCompletion(monthEnd, on("2027-01-31"), "2027-01-31")).toBe("2027-03-31");
    const lastFriday = calendar("2026-12-25", { frequency: "monthly", monthlyMode: "last_weekday" });
    expect(dayAfterCompletion(lastFriday, on("2026-12-25"), "2026-12-25")).toBe("2027-01-29");
    const leap = calendar("2028-02-29", { frequency: "yearly" });
    expect(dayAfterCompletion(leap, on("2028-02-29"), "2028-02-29")).toBe("2032-02-29");
  });

  it("ends after the last day, the last time and the end of the calendar", () => {
    const until = calendar("2026-12-08", { frequency: "weekly", weekdays: [2], until: "2026-12-20" });
    expect(dayAfterCompletion(until, on("2026-12-08"), "2026-12-08")).toBe("2026-12-15");
    expect(dayAfterCompletion(until, on("2026-12-15"), "2026-12-15")).toBeNull();
    const twice = calendar("2026-12-08", { count: 2 });
    expect(dayAfterCompletion(twice, on("2026-12-08"), "2026-12-08")).toBe("2026-12-09");
    expect(dayAfterCompletion(twice, on("2026-12-09"), "2026-12-09")).toBeNull();
    // Missed days count too: both times have passed.
    expect(dayAfterCompletion(twice, on("2026-12-08"), "2026-12-20")).toBeNull();
    expect(dayAfterCompletion(calendar("2100-12-31", {}), on("2100-12-31"), "2100-12-31")).toBeNull();
  });
});

describe("the next day after completion", () => {
  const every = (interval: number, frequency: "daily" | "weekly" | "monthly"): TaskSeriesRule => ({ mode: "completion", interval, frequency });
  const planned = (plannedFor: string | null) => ({ seriesDay: null, plannedFor });

  it("counts from the day it was done, late or early", () => {
    expect(dayAfterCompletion(every(14, "daily"), planned("2026-12-01"), "2026-12-20")).toBe("2027-01-03");
    expect(dayAfterCompletion(every(2, "weekly"), planned("2026-12-24"), "2026-12-20")).toBe("2027-01-03");
  });

  it("keeps to the end of a shorter month", () => {
    expect(addInterval("2027-01-31", "monthly", 1)).toBe("2027-02-28");
    expect(addInterval("2028-01-31", "monthly", 1)).toBe("2028-02-29");
    expect(addInterval("2026-12-31", "monthly", 2)).toBe("2027-02-28");
    expect(addInterval("2028-02-29", "monthly", 12)).toBe("2029-02-28");
    expect(dayAfterCompletion(every(1, "monthly"), planned(null), "2100-12-15")).toBeNull();
  });

  it("counts a skip from the skipped day, or from today when it was overdue", () => {
    expect(dayAfterSkip(every(14, "daily"), planned("2026-12-24"), "2026-12-20")).toBe("2027-01-07");
    expect(dayAfterSkip(every(14, "daily"), planned("2026-12-01"), "2026-12-20")).toBe("2027-01-03");
    expect(dayAfterSkip(tuesdays, on("2026-12-08"), "2026-12-20")).toBe("2026-12-22");
  });

  it("does not lose a day when the clock changes", () => {
    // 28 March and 25 October 2027; just after and just before midnight in Warsaw.
    const spring = todayInWarsaw(new Date("2027-03-27T23:30:00Z"));
    expect(spring).toBe("2027-03-28");
    expect(dayAfterCompletion(every(1, "daily"), planned(spring), spring)).toBe("2027-03-29");
    const autumn = todayInWarsaw(new Date("2027-10-31T22:30:00Z"));
    expect(autumn).toBe("2027-10-31");
    expect(dayAfterCompletion(every(1, "daily"), planned(autumn), autumn)).toBe("2027-11-01");
    expect(dayAfterCompletion(calendar("2027-10-30", {}), on("2027-10-31"), autumn)).toBe("2027-11-01");
  });
});

describe("the first day, forecasts and the form's view of a repeat", () => {
  it("starts on the first fitting day", () => {
    expect(firstDay("2026-12-08", rule({ frequency: "weekly", weekdays: [1, 5] }))).toBe("2026-12-11");
    expect(firstDay("2026-12-04", rule({ frequency: "monthly", monthlyMode: "last_weekday" }))).toBe("2026-12-25");
    expect(firstDay("2026-12-31", rule({ frequency: "monthly", monthlyMode: "day" }))).toBe("2026-12-31");
  });

  it("forecasts only days after the open occurrence and after today", () => {
    expect(forecastDays(tuesdays, on("2026-12-08"), "2026-12-15", "2026-12-01", "2026-12-31")).toEqual(["2026-12-22", "2026-12-29"]);
    expect(forecastDays(tuesdays, on("2026-12-22", "2026-12-24"), "2026-12-15", "2026-12-01", "2026-12-31")).toEqual(["2026-12-29"]);
    expect(forecastDays(tuesdays, on("2026-12-08"), "2026-12-15", "2026-11-01", "2026-12-10")).toEqual([]);
    expect(forecastDays({ mode: "completion", interval: 1, frequency: "daily" }, on("2026-12-08"), "2026-12-08", "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("counts the remaining times from the open occurrence", () => {
    const series = calendar("2026-12-08", { count: 10 });
    expect(repeatFrom(series, "2026-12-11")).toMatchObject({ rule: { count: 7 } });
    expect(repeatToken(repeatFrom(series, "2026-12-08"))).not.toBe(repeatToken(repeatFrom(series, "2026-12-11")));
    expect(repeatToken(null)).toBe("");
  });

  it("says how a task repeats", () => {
    expect(taskRepeatLabel(calendar("2026-12-08", { frequency: "weekly", interval: 2, weekdays: [2] }))).toBe("co 2 tygodnie");
    expect(taskRepeatLabel({ mode: "completion", interval: 14, frequency: "daily" })).toBe("14 dni po wykonaniu");
    expect(taskRepeatLabel({ mode: "completion", interval: 1, frequency: "monthly" })).toBe("1 miesiąc po wykonaniu");
    expect(taskRepeatSummary(calendar("2026-12-07", { frequency: "weekly", interval: 2, weekdays: [1, 4] }))).toBe("Co 2 tygodnie: pn, czw");
  });
});

describe("the repeat fields of a form", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries({ repeat: "weekly", repeatInterval: "1", repeatEnd: "never", completionInterval: "14", completionFrequency: "daily", ...values })) {
      data.append(name, value);
    }
    return data;
  };
  const parse = (values: Record<string, string>) => newTaskSchema.safeParse({
    scope: "personal", title: "Kwiaty", plannedFor: values.plannedFor ?? "", repeat: taskRepeatInput(form(values), "2026-12-08"),
  });

  it("tells a form without repeat fields from one that does not repeat", () => {
    expect(taskRepeatInput(form({}), "2026-12-08")).toBeUndefined();
    expect(taskRepeatInput(form({ repeatMode: "" }), "2026-12-08")).toBeNull();
  });

  it("takes the weekday of the task's day, or of today, when none was chosen", () => {
    expect(parse({ repeatMode: "calendar", plannedFor: "2026-12-10" }).data?.repeat).toMatchObject({ rule: { weekdays: [4] } });
    expect(parse({ repeatMode: "calendar" }).data?.repeat).toMatchObject({ rule: { weekdays: [2] } });
    expect(parse({ repeatMode: "calendar", plannedFor: "2026-02-30" }).success).toBe(false);
  });

  it("reads only the chosen kind and names the wrong field", () => {
    expect(parse({ repeatMode: "completion", repeatInterval: "x" }).data?.repeat).toEqual({ mode: "completion", frequency: "daily", interval: 14 });
    const wrong = parse({ repeatMode: "completion", completionInterval: "0" });
    expect(wrong.error && taskRepeatErrors(wrong.error)).toEqual({ completionInterval: "Podaj odstęp od 1 do 99." });
    const interval = parse({ repeatMode: "calendar", repeatInterval: "100" });
    expect(interval.error && taskRepeatErrors(interval.error)).toEqual({ repeatInterval: "Podaj odstęp od 1 do 99." });
    expect(parse({ repeatMode: "co-chwile" }).success).toBe(false);
  });
});
