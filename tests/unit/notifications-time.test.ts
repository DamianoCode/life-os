import { describe, expect, it } from "vitest";
import { todayInWarsaw, timeInWarsaw, warsawInstant } from "../../src/lib/warsaw-date";
import { afterQuiet, isQuiet } from "../../src/modules/notifications/quiet";
import { reminderField, reminderLead } from "../../src/modules/notifications/reminder";
import { digestMessage, digestWindow, type DigestContent } from "../../src/modules/notifications/sources/digest-text";
import { reminderWindow, whenText } from "../../src/modules/notifications/sources/when";
import { defaultSettings, settingsSchema } from "../../src/modules/notifications/settings-form";

const iso = (date: Date) => date.toISOString();
const night = { from: "22:00", to: "07:00" };

describe("Warsaw's clock", () => {
  it.each([
    ["2027-01-10", "15:00", "2027-01-10T14:00:00.000Z"],
    ["2027-07-10", "15:00", "2027-07-10T13:00:00.000Z"],
    ["2027-07-10", "00:30", "2027-07-09T22:30:00.000Z"],
    // Spring forward on 28 March 2027: 2:00 → 3:00.
    ["2027-03-28", "01:59", "2027-03-28T00:59:00.000Z"],
    ["2027-03-28", "02:30", "2027-03-28T01:30:00.000Z"],
    ["2027-03-28", "03:00", "2027-03-28T01:00:00.000Z"],
    ["2027-03-28", "07:30", "2027-03-28T05:30:00.000Z"],
    // Back on 31 October 2027: 3:00 → 2:00, and 2:30 comes twice.
    ["2027-10-31", "01:30", "2027-10-30T23:30:00.000Z"],
    ["2027-10-31", "02:30", "2027-10-31T00:30:00.000Z"],
    ["2027-10-31", "03:00", "2027-10-31T02:00:00.000Z"],
    ["2027-10-31", "07:30", "2027-10-31T06:30:00.000Z"],
  ])("%s %s is %s", (day, time, expected) => expect(iso(warsawInstant(day, time))).toBe(expected));

  it("shows the same time back on every hour of a year", () => {
    for (let at = Date.parse("2027-01-01T00:15:00Z"); at < Date.parse("2028-01-01T00:00:00Z"); at += 3_600_000) {
      const instant = new Date(at);
      const back = warsawInstant(todayInWarsaw(instant), timeInWarsaw(instant));
      // Only the hour that comes twice may give its first copy.
      if (back.getTime() !== at) expect(iso(instant)).toBe("2027-10-31T01:15:00.000Z");
    }
  });
});

describe("quiet hours", () => {
  it("go through midnight and end exactly at their end", () => {
    expect(isQuiet(warsawInstant("2027-01-10", "21:59"), night)).toBe(false);
    expect(isQuiet(warsawInstant("2027-01-10", "22:00"), night)).toBe(true);
    expect(isQuiet(warsawInstant("2027-01-11", "06:59"), night)).toBe(true);
    expect(isQuiet(warsawInstant("2027-01-11", "07:00"), night)).toBe(false);
    expect(isQuiet(warsawInstant("2027-01-11", "13:30"), { from: "13:00", to: "14:00" })).toBe(true);
    expect(isQuiet(warsawInstant("2027-01-11", "23:00"), null)).toBe(false);
  });

  it("hold until the morning, by the clock also when it changes at night", () => {
    expect(iso(afterQuiet(warsawInstant("2027-01-10", "23:00"), night))).toBe("2027-01-11T06:00:00.000Z");
    expect(iso(afterQuiet(warsawInstant("2027-01-11", "03:00"), night))).toBe("2027-01-11T06:00:00.000Z");
    expect(iso(afterQuiet(warsawInstant("2027-03-27", "23:00"), night))).toBe("2027-03-28T05:00:00.000Z");
    expect(iso(afterQuiet(warsawInstant("2027-10-30", "23:00"), night))).toBe("2027-10-31T06:00:00.000Z");
    const noon = warsawInstant("2027-01-11", "12:00");
    expect(afterQuiet(noon, night)).toBe(noon);
  });
});

describe("reminders", () => {
  const start = warsawInstant("2027-01-10", "15:00");
  it("make sense for an hour, or until the start when set further ahead", () => {
    expect(reminderWindow(start, 0)).toEqual({ due: start, expires: warsawInstant("2027-01-10", "16:00") });
    expect(reminderWindow(start, 15)).toEqual({ due: warsawInstant("2027-01-10", "14:45"), expires: warsawInstant("2027-01-10", "15:45") });
    expect(reminderWindow(start, 1440)).toEqual({ due: warsawInstant("2027-01-09", "15:00"), expires: start });
  });

  it("have defaults, and can be turned off", () => {
    expect([reminderLead("task", null), reminderLead("event", null), reminderLead("event", 0), reminderLead("task", -1)]).toEqual([0, 15, 0, null]);
    const form = new FormData();
    expect(reminderField(form)).toBeUndefined();
    form.set("reminder", "-1");
    expect(reminderField(form)).toBe(-1);
    form.set("reminder", "za chwilę");
    expect(reminderField(form)).toBeNaN();
  });

  it("say when", () => {
    const now = warsawInstant("2027-01-10", "14:00");
    expect(whenText("2027-01-10", "08:05", now)).toBe("Dziś o 8:05");
    expect(whenText("2027-01-11", null, now)).toBe("Jutro");
    expect(whenText("2027-01-14", "15:00", now)).toBe("Czwartek, 14 stycznia o 15:00");
  });
});

describe("morning digest", () => {
  const empty: DigestContent = { today: "2027-01-10", tasks: [], overdue: [], events: [], bills: [], meals: [], expiring: [] };
  it("says nothing on an empty day", () => expect(digestMessage(empty)).toBeNull());

  it("counts and names what there is", () => {
    expect(digestMessage({
      ...empty, tasks: ["8:00 Śmieci", "Pranie", "Kwiaty", "Okna", "Kurz"], overdue: ["Rachunek"],
      events: [{ title: "Urodziny", time: null }, { title: "Dentysta", time: "10:00" }],
      bills: [{ name: "Prąd", overdue: true }, { name: "Czynsz", overdue: false }], meals: ["Pierogi"],
      expiring: [{ name: "mleko", day: "2027-01-10" }, { name: "jajka", day: "2027-01-11" }, { name: "ser", day: "2027-01-13" }],
    })).toEqual({
      title: "Dziś: 5 zadań, 1 zaległe, 2 wydarzenia, 2 opłaty", path: "/",
      body: "Urodziny, 10:00 Dentysta\nZadania: 8:00 Śmieci, Pranie, Kwiaty i jeszcze 2\nZaległe: Rachunek\nOpłaty: Prąd (zaległa), Czynsz\nJadłospis: Pierogi\n"
        + "Kończy się termin: mleko (dziś), jajka (jutro), ser (13.01)",
    });
    expect(digestMessage({ ...empty, meals: ["Zupa"] })).toMatchObject({ title: "Dziś w domu", body: "Jadłospis: Zupa" });
  });

  const due = (now: Date, digestTime: string, digestSetAt: Date | null = null) => {
    const digest = digestWindow(now, { ...defaultSettings, digestTime, digestSetAt });
    return digest && [digest.today, iso(digest.due)];
  };

  it("is due at its time, or after the quiet hours", () => {
    const noon = warsawInstant("2027-01-10", "12:00");
    expect(due(noon, "07:30")).toEqual(["2027-01-10", "2027-01-10T06:30:00.000Z"]);
    expect(due(noon, "05:00")).toEqual(["2027-01-10", "2027-01-10T06:00:00.000Z"]);
    expect(due(noon, "23:00")).toEqual(["2027-01-10", "2027-01-10T06:00:00.000Z"]);
    expect(due(noon, "07:30", warsawInstant("2027-01-10", "09:00"))).toBeNull();
    // The day the clocks change.
    expect(due(warsawInstant("2027-03-28", "12:00"), "07:30")).toEqual(["2027-03-28", "2027-03-28T05:30:00.000Z"]);
  });
});

describe("settings form", () => {
  const input = { on: ["digest", "task"], digestTime: "07:30", quiet: night, hideContent: false };
  it("takes known kinds and different hours", () => {
    expect(settingsSchema.safeParse(input).success).toBe(true);
    expect(settingsSchema.safeParse({ ...input, quiet: null }).success).toBe(true);
    expect(settingsSchema.safeParse({ ...input, on: ["inne"] }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...input, digestTime: "" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...input, quiet: { from: "22:00", to: "22:00" } }).success).toBe(false);
  });
});
