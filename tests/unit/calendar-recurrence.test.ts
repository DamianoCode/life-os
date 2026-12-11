import { describe, expect, it } from "vitest";
import {
  applyChanges, carryExceptions, changedStart, dropToken, expandSeries, shiftExceptions, shiftRule, isOccurrence, occurrenceOf, occurrencesBefore, occurrencesBetween, ruleProblem,
  sameRule, splitRule, maskToWeekdays, weekdaysToMask, type OccurrenceException, type OccurrenceFields, type RepeatRule,
} from "../../src/modules/calendar/recurrence";

const rule = (overrides: Partial<RepeatRule> & Pick<RepeatRule, "frequency">): RepeatRule => ({
  interval: 1, weekdays: null, monthlyMode: null, until: null, count: null, ...overrides,
});
const daily = rule({ frequency: "daily" });
const all = (start: string, repeat: RepeatRule | null, to = "2100-12-31") => occurrencesBetween(start, repeat, start, to);

describe("occurrencesBetween", () => {
  it("has only the start day without a rule", () => {
    expect(occurrencesBetween("2026-12-08", null, "2026-12-01", "2026-12-31")).toEqual(["2026-12-08"]);
    expect(occurrencesBetween("2026-12-08", null, "2026-12-09", "2026-12-31")).toEqual([]);
  });

  it("repeats daily with an interval, a count and an end day", () => {
    expect(occurrencesBetween("2026-12-08", daily, "2026-12-07", "2026-12-11"))
      .toEqual(["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(occurrencesBetween("2026-12-08", { ...daily, interval: 3 }, "2026-12-09", "2026-12-20"))
      .toEqual(["2026-12-11", "2026-12-14", "2026-12-17", "2026-12-20"]);
    expect(all("2026-12-30", { ...daily, count: 3 })).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(all("2026-12-30", { ...daily, until: "2027-01-01" })).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("repeats weekly on several weekdays, skipping those before the start in the first week", () => {
    // 2026-12-09 is a Wednesday.
    const mwf = rule({ frequency: "weekly", weekdays: [1, 3, 5] });
    expect(occurrencesBetween("2026-12-09", mwf, "2026-12-07", "2026-12-20"))
      .toEqual(["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18"]);
    expect(all("2026-12-09", { ...mwf, count: 4 })).toEqual(["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16"]);
  });

  it("repeats every 2 weeks counted from the start week's Monday", () => {
    const biweekly = rule({ frequency: "weekly", interval: 2, weekdays: [1, 3] });
    expect(occurrencesBetween("2026-12-09", biweekly, "2026-12-01", "2027-01-10"))
      .toEqual(["2026-12-09", "2026-12-21", "2026-12-23", "2027-01-04", "2027-01-06"]);
  });

  it("repeats monthly on the same day and skips months without it (31st)", () => {
    const monthly = rule({ frequency: "monthly", monthlyMode: "day" });
    expect(occurrencesBetween("2026-12-15", monthly, "2027-01-01", "2027-03-31")).toEqual(["2027-01-15", "2027-02-15", "2027-03-15"]);
    expect(all("2027-01-31", monthly, "2027-08-31"))
      .toEqual(["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31", "2027-08-31"]);
    // Skipped months are not counted.
    expect(all("2027-01-31", { ...monthly, count: 3 })).toEqual(["2027-01-31", "2027-03-31", "2027-05-31"]);
    expect(all("2027-01-30", { ...monthly, count: 2 })).toEqual(["2027-01-30", "2027-03-30"]);
  });

  it("repeats monthly on the n-th weekday, skipping months without a 5th one", () => {
    // 2026-12-08: the 2nd Tuesday of December 2026.
    expect(all("2026-12-08", rule({ frequency: "monthly", monthlyMode: "weekday", count: 3 })))
      .toEqual(["2026-12-08", "2027-01-12", "2027-02-09"]);
    // 2026-12-29: the 5th Tuesday; January and February 2027 have only four.
    expect(all("2026-12-29", rule({ frequency: "monthly", monthlyMode: "weekday", count: 2 })))
      .toEqual(["2026-12-29", "2027-03-30"]);
  });

  it("repeats monthly on the last weekday (ostatni piątek)", () => {
    expect(all("2026-12-25", rule({ frequency: "monthly", monthlyMode: "last_weekday", count: 4 })))
      .toEqual(["2026-12-25", "2027-01-29", "2027-02-26", "2027-03-26"]);
    expect(all("2026-12-25", rule({ frequency: "monthly", monthlyMode: "last_weekday", interval: 3, count: 3 })))
      .toEqual(["2026-12-25", "2027-03-26", "2027-06-25"]);
  });

  it("repeats yearly and skips 29 February in common years, also at the 2100 limit", () => {
    expect(all("2028-02-29", rule({ frequency: "yearly", count: 3 }))).toEqual(["2028-02-29", "2032-02-29", "2036-02-29"]);
    expect(all("2028-02-29", rule({ frequency: "yearly", interval: 2, until: "2036-12-31" })))
      .toEqual(["2028-02-29", "2032-02-29", "2036-02-29"]);
    // 2100 is not a leap year: nothing after 2096, and the walk stops at 2100-12-31.
    expect(all("2096-02-29", rule({ frequency: "yearly" }))).toEqual(["2096-02-29"]);
    expect(all("2096-02-29", rule({ frequency: "yearly", count: 5 }))).toEqual(["2096-02-29"]);
    expect(all("2099-03-15", rule({ frequency: "yearly" }))).toEqual(["2099-03-15", "2100-03-15"]);
  });

  it("finds occurrences in a range far from the start without walking from it", () => {
    const weekly = rule({ frequency: "weekly", weekdays: [1] });
    expect(occurrencesBetween("2000-01-03", weekly, "2099-12-01", "2099-12-31"))
      .toEqual(["2099-12-07", "2099-12-14", "2099-12-21", "2099-12-28"]);
    expect(occurrencesBetween("2000-01-01", daily, "2100-12-30", "2101-01-05")).toEqual(["2100-12-30", "2100-12-31"]);
    expect(occurrencesBetween("2000-01-31", rule({ frequency: "monthly", monthlyMode: "day" }), "2099-01-01", "2099-04-30"))
      .toEqual(["2099-01-31", "2099-03-31"]);
  });

  it("cuts a series that the range crosses at both ends", () => {
    const series = rule({ frequency: "weekly", weekdays: [2], until: "2027-01-12" });
    expect(occurrencesBetween("2026-11-03", series, "2026-12-28", "2027-02-07")).toEqual(["2026-12-29", "2027-01-05", "2027-01-12"]);
    expect(occurrencesBetween("2026-11-03", series, "2027-01-13", "2027-02-07")).toEqual([]);
    expect(occurrencesBetween("2026-12-08", daily, "2026-12-01", "2026-12-31", 5)).toHaveLength(5);
  });
});

describe("rule helpers", () => {
  it("checks the start day against the rule", () => {
    expect(ruleProblem("2026-12-08", rule({ frequency: "weekly", weekdays: [1, 3] }))).toBe("weekday");
    expect(ruleProblem("2026-12-08", rule({ frequency: "weekly", weekdays: [2] }))).toBeNull();
    expect(ruleProblem("2026-12-18", rule({ frequency: "monthly", monthlyMode: "last_weekday" }))).toBe("last_weekday");
    expect(ruleProblem("2026-12-08", { ...daily, until: "2026-12-07" })).toBe("until");
  });

  it("stores weekdays as a bit mask and compares rules", () => {
    expect(weekdaysToMask([1, 3, 5])).toBe(0b10101);
    expect(maskToWeekdays(0b1000001)).toEqual([1, 7]);
    expect(sameRule(daily, { ...daily })).toBe(true);
    expect(sameRule(daily, { ...daily, count: 2 })).toBe(false);
    expect(sameRule(null, null)).toBe(true);
    expect(sameRule(daily, null)).toBe(false);
  });

  it("counts occurrences before a day and recognises occurrences", () => {
    const series = rule({ frequency: "weekly", weekdays: [1, 3] });
    expect(occurrencesBefore("2026-12-07", series, "2026-12-16")).toBe(3);
    expect(isOccurrence("2026-12-07", series, "2026-12-16")).toBe(true);
    expect(isOccurrence("2026-12-07", series, "2026-12-15")).toBe(false);
    expect(isOccurrence("2026-12-07", series, "2026-12-01")).toBe(false);
  });
});

describe("splitRule (To i następne)", () => {
  const weekly = rule({ frequency: "weekly", weekdays: [2], count: 5 });
  const start = "2026-12-01";
  const days = all(start, weekly);

  it("leaves nothing before the first occurrence", () => {
    expect(splitRule(start, weekly, start)).toEqual({ head: null, tail: weekly });
  });

  it("splits in the middle without losing or repeating an occurrence", () => {
    const { head, tail } = splitRule(start, weekly, days[2]);
    expect(head).toEqual({ ...weekly, count: null, until: "2026-12-14" });
    expect(tail.count).toBe(3);
    expect([...all(start, head), ...all(days[2], tail)]).toEqual(days);
  });

  it("keeps a single occurrence after a split on the last one", () => {
    const last = days[days.length - 1];
    const { head, tail } = splitRule(start, weekly, last);
    expect(all(start, head)).toEqual(days.slice(0, -1));
    expect(all(last, tail)).toEqual([last]);
    const open = rule({ frequency: "daily", until: "2026-12-10" });
    const split = splitRule(start, open, "2026-12-10");
    expect(all("2026-12-10", split.tail)).toEqual(["2026-12-10"]);
    expect(all(start, split.head)).toHaveLength(9);
  });
});

describe("expandSeries and exceptions", () => {
  const series: OccurrenceFields & { rule: RepeatRule } = {
    day: "2026-12-01", startTime: "09:00", endTime: "10:00", title: "Basen", location: "Pływalnia", note: null,
    rule: rule({ frequency: "weekly", weekdays: [2] }),
  };
  const changed = (occurrenceDay: string, fields: Partial<OccurrenceFields> = {}): OccurrenceException => ({
    occurrenceDay, cancelled: false, day: occurrenceDay, startTime: "09:00", endTime: "10:00", title: "Basen",
    location: "Pływalnia", note: null, ...fields,
  });

  it("takes cancelled occurrences away and shows changed ones in their place", () => {
    const shown = expandSeries(series, [
      { occurrenceDay: "2026-12-08", cancelled: true },
      changed("2026-12-15", { title: "Basen z Olą", startTime: "11:00", endTime: null }),
    ], "2026-12-01", "2026-12-21");
    expect(shown.map(({ day, title, startTime, changed: isChanged }) => [day, title, startTime, isChanged])).toEqual([
      ["2026-12-01", "Basen", "09:00", false],
      ["2026-12-15", "Basen z Olą", "11:00", true],
    ]);
  });

  it("shows a moved occurrence on its new day, also from outside the range, and not on the old one", () => {
    const moved = [changed("2026-12-29", { day: "2027-01-02" }), changed("2027-01-05", { day: "2026-12-30" })];
    const january = expandSeries(series, moved, "2027-01-01", "2027-01-31").map(({ day, occurrence }) => [day, occurrence]);
    expect(january).toEqual([
      ["2027-01-02", "2026-12-29"], ["2027-01-12", "2027-01-12"], ["2027-01-19", "2027-01-19"], ["2027-01-26", "2027-01-26"],
    ]);
    const december = expandSeries(series, moved, "2026-12-22", "2026-12-31").map(({ day }) => day);
    expect(december).toEqual(["2026-12-22", "2026-12-30"]);
  });

  it("ignores exceptions on days the rule does not have", () => {
    expect(expandSeries(series, [changed("2026-12-09", { day: "2026-12-10" })], "2026-12-07", "2026-12-13").map(({ day }) => day))
      .toEqual(["2026-12-08"]);
  });

  it("finds one occurrence by its rule day", () => {
    expect(occurrenceOf(series, [], "2026-12-08")).toMatchObject({ day: "2026-12-08", occurrence: "2026-12-08", changed: false });
    expect(occurrenceOf(series, [{ occurrenceDay: "2026-12-08", cancelled: true }], "2026-12-08")).toBeNull();
    expect(occurrenceOf(series, [], "2026-12-09")).toBeNull();
    expect(occurrenceOf(series, [changed("2026-12-08", { day: "2026-12-10" })], "2026-12-08")).toMatchObject({ day: "2026-12-10", changed: true });
  });

  it("carries exceptions to a changed series: kept fields follow, unmatched days are dropped", () => {
    const exceptions: OccurrenceException[] = [
      { occurrenceDay: "2026-12-08", cancelled: true },
      changed("2026-12-15", { title: "Basen z Olą" }),
      changed("2026-12-22", { startTime: "18:00", endTime: null }),
    ];
    const after = { ...series, title: "Pływanie", startTime: "07:00", endTime: "08:00" };
    const kept = carryExceptions(series, after, exceptions);
    expect(kept.dropped).toEqual([]);
    expect(kept.kept).toEqual([
      { occurrenceDay: "2026-12-08", cancelled: true },
      changed("2026-12-15", { title: "Basen z Olą", startTime: "07:00", endTime: "08:00" }),
      changed("2026-12-22", { title: "Pływanie", startTime: "18:00", endTime: null }),
    ]);
    const thursdays = carryExceptions(series, { ...after, day: "2026-12-03", rule: rule({ frequency: "weekly", weekdays: [4] }) }, exceptions);
    expect(thursdays).toEqual({ kept: [], dropped: ["2026-12-15", "2026-12-22"], restored: ["2026-12-08"] });
    expect(dropToken(thursdays)).toBe("z2026-12-15,z2026-12-22,u2026-12-08");
    expect(dropToken(kept)).toBe("");
    expect(carryExceptions(series, { ...after, rule: null }, exceptions).dropped).toHaveLength(2);
  });

  it("shows two occurrences on one day when one was moved onto another", () => {
    const shown = expandSeries(series, [changed("2026-12-08", { day: "2026-12-15", title: "Przeniesiony" })], "2026-12-14", "2026-12-20");
    expect(shown.map(({ day, occurrence, title }) => [day, occurrence, title])).toEqual([
      ["2026-12-15", "2026-12-08", "Przeniesiony"], ["2026-12-15", "2026-12-15", "Basen"],
    ]);
  });

  it("applies the limit after cancelled occurrences are taken away", () => {
    const cancelledFirst = [{ occurrenceDay: "2026-12-01", cancelled: true as const }];
    expect(expandSeries(series, cancelledFirst, "2026-12-01", "2026-12-31", 1).map(({ day }) => day)).toEqual(["2026-12-08"]);
    expect(expandSeries(series, [], "2026-12-01", "2026-12-31", 2).map(({ day }) => day)).toEqual(["2026-12-01", "2026-12-08"]);
  });

  it("takes only the fields changed against the opened occurrence", () => {
    const opened = changed("2026-12-15", { title: "Wyjątek", startTime: "11:00", endTime: null });
    if (opened.cancelled) throw new Error();
    expect(applyChanges(series, opened, { ...opened, title: "Nowy tytuł" })).toEqual({
      title: "Nowy tytuł", startTime: "09:00", endTime: "10:00", location: "Pływalnia", note: null,
    });
    expect(applyChanges(series, opened, { ...opened, endTime: "12:00" })).toMatchObject({ title: "Basen", startTime: "11:00", endTime: "12:00" });
  });

  it("moves exceptions along with a series moved without changing its rule", () => {
    const exceptions: OccurrenceException[] = [
      { occurrenceDay: "2026-12-08", cancelled: true },
      changed("2026-12-15", { title: "Inny" }),
      changed("2026-12-22", { day: "2026-12-23" }),
    ];
    const weekly = series.rule;
    expect(shiftRule(weekly, 1)).toEqual({ ...weekly, weekdays: [3] });
    expect(shiftRule(rule({ frequency: "weekly", weekdays: [7, 1] }), 1)).toMatchObject({ weekdays: [1, 2] });
    expect(shiftExceptions(weekly, shiftRule(weekly, 1), 1, exceptions)).toEqual([
      { occurrenceDay: "2026-12-09", cancelled: true },
      changed("2026-12-16", { title: "Inny" }),
      changed("2026-12-23", { day: "2026-12-23" }),
    ]);
    // A really changed rule keeps the dates (and the confirmation tells what is lost).
    expect(shiftExceptions(weekly, { ...weekly, interval: 2 }, 1, exceptions)).toEqual(exceptions);
    const monthly = rule({ frequency: "monthly", monthlyMode: "day" });
    const moved = shiftExceptions(monthly, monthly, 1, [{ occurrenceDay: "2027-03-04", cancelled: true }]);
    expect(carryExceptions(series, { ...series, day: "2027-01-05", rule: monthly }, moved)).toMatchObject({ restored: [], dropped: [] });
  });

  it("counts a changed series from the same day as the form", () => {
    expect(changedStart("all", "2027-01-05", "2027-01-12", 0)).toBe("2027-01-05");
    expect(changedStart("all", "2027-01-05", "2027-01-12", 1)).toBe("2027-01-06");
    expect(changedStart("following", "2027-01-05", "2027-01-12", -1)).toBe("2027-01-11");
  });
});
