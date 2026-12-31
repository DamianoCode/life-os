import { describe, expect, it } from "vitest";
import {
  allKindsParam, anchorForMonth, calendarHref, coveringRanges, kindsParam, parseDayParam, shiftMonth, stepLocation, toggleKind,
  type CalendarLocation,
} from "../../src/app/_calendar/calendar-url";
import { chipParts, dayName, emptyRunLabel, entriesLabel, monthLabel } from "../../src/app/_calendar/calendar-text";

const today = "2026-12-08";
const base: CalendarLocation = { householdId: "dom-1", view: null, month: "2026-12", anchor: today, kinds: null };

describe("calendar addresses", () => {
  it("leaves out parameters equal to their defaults", () => {
    expect(calendarHref(base, today)).toBe("/kalendarz?dom=dom-1");
    expect(calendarHref({ ...base, householdId: undefined }, today)).toBe("/kalendarz");
    expect(calendarHref({ ...base, view: "miesiac", month: "2027-01" }, today)).toBe("/kalendarz?dom=dom-1&widok=miesiac&miesiac=2027-01");
    expect(calendarHref({ ...base, view: "tydzien", anchor: "2026-12-15" }, today)).toBe("/kalendarz?dom=dom-1&widok=tydzien&dzien=2026-12-15");
    expect(calendarHref({ ...base, view: "agenda" }, today)).toBe("/kalendarz?dom=dom-1&widok=agenda");
  });

  it("keeps the filter and the open day", () => {
    expect(calendarHref({ ...base, kinds: ["task", "meal"], panel: "2026-12-09" }, today))
      .toBe("/kalendarz?dom=dom-1&rodzaje=task%2Cmeal&panel=2026-12-09");
    expect(calendarHref({ ...base, kinds: ["event", "task", "bill", "meal", "expiry", "expenses"] }, today))
      .toBe(`/kalendarz?dom=dom-1&rodzaje=${allKindsParam}`);
  });

  it("keeps the occurrence of a repeating event only together with the event", () => {
    const event = "77777777-7777-4777-8777-777777777777";
    expect(calendarHref({ ...base, panel: "2026-12-09", event, occurrence: "2026-12-08" }, today))
      .toBe(`/kalendarz?dom=dom-1&panel=2026-12-09&wydarzenie=${event}&wystapienie=2026-12-08`);
    expect(calendarHref({ ...base, panel: "2026-12-09", occurrence: "2026-12-08" }, today))
      .toBe("/kalendarz?dom=dom-1&panel=2026-12-09");
  });

  it("parses only real days in 2000–2100", () => {
    expect(parseDayParam("2026-12-08")).toBe("2026-12-08");
    expect(parseDayParam(["2026-12-08", "2026-12-09"])).toBe("2026-12-08");
    expect(parseDayParam("2026-02-31")).toBeNull();
    expect(parseDayParam("1999-12-31")).toBeNull();
    expect(parseDayParam("jutro")).toBeNull();
    expect(parseDayParam(undefined)).toBeNull();
  });

  it("toggles kinds in the fixed order and never empties the filter", () => {
    expect(toggleKind(["meal", "task"], "event")).toEqual(["event", "task", "meal"]);
    expect(toggleKind(["task", "meal"], "task")).toEqual(["meal"]);
    expect(toggleKind(["meal"], "meal")).toBeNull();
    expect(kindsParam(["meal", "task"])).toBe("task,meal");
  });

  it("steps months, weeks and agenda windows", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(stepLocation(base, "miesiac", 1)).toMatchObject({ view: "miesiac", month: "2027-01" });
    expect(stepLocation({ ...base, panel: today }, "tydzien", -1)).toMatchObject({ view: "tydzien", anchor: "2026-12-01", panel: undefined });
    expect(stepLocation(base, "agenda", 1)).toMatchObject({ view: "agenda", anchor: "2026-12-22", month: "2026-12" });
    expect(anchorForMonth("2026-12", today)).toBe(today);
    expect(anchorForMonth("2027-02", today)).toBe("2027-02-01");
  });
});

describe("calendar loading ranges", () => {
  it("merges a month grid with an agenda inside or next to it while the union fits 42 days", () => {
    expect(coveringRanges([{ from: "2026-11-30", to: "2027-01-10" }, { from: "2026-12-08", to: "2026-12-21" }]))
      .toEqual([{ from: "2026-11-30", to: "2027-01-10" }]);
    expect(coveringRanges([{ from: "2026-11-30", to: "2027-01-10" }, { from: "2026-12-08", to: "2026-12-08" }]))
      .toEqual([{ from: "2026-11-30", to: "2027-01-10" }]);
  });

  it("splits when the union would pass 42 days", () => {
    // June 2026 starts on Monday; the agenda from 30 June runs past the grid's last day (12 July).
    expect(coveringRanges([{ from: "2026-06-01", to: "2026-07-12" }, { from: "2026-06-30", to: "2026-07-13" }]))
      .toEqual([{ from: "2026-06-01", to: "2026-07-12" }, { from: "2026-06-30", to: "2026-07-13" }]);
    expect(coveringRanges([{ from: "2026-12-01", to: "2026-12-07" }, { from: "2027-06-01", to: "2027-06-01" }]))
      .toEqual([{ from: "2026-12-01", to: "2026-12-07" }, { from: "2027-06-01", to: "2027-06-01" }]);
  });
});

describe("calendar labels", () => {
  it("names months, days and counts in Polish", () => {
    expect(monthLabel("2026-12")).toBe("grudzień 2026");
    expect(dayName("2026-12-08", 3)).toBe("Wtorek, 8 grudnia: 3 wpisy");
    expect(dayName("2026-12-08", 0)).toBe("Wtorek, 8 grudnia: brak wpisów");
    expect(entriesLabel(1)).toBe("1 wpis");
    expect(entriesLabel(5)).toBe("5 wpisów");
    expect(emptyRunLabel(["2026-12-09"])).toBe("Środa, 9 grudnia");
    expect(emptyRunLabel(["2026-12-09", "2026-12-10", "2026-12-11"])).toBe("9–11 grudnia");
    expect(emptyRunLabel(["2026-12-31", "2027-01-01"])).toBe("31 grudnia – 1 stycznia");
  });

  it("labels the expense day total", () => {
    const { lead, text } = chipParts({
      kind: "expenses", id: "expenses:2026-12-08", date: today, time: null, title: "Wydatki", href: "/budzet",
      private: false, totalMinor: "18450", count: 3,
    });
    expect([lead, text.replace(/\s/g, " ")]).toEqual(["Wydatki", "184,50 zł"]);
  });
});
