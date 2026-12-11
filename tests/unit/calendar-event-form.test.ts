import { describe, expect, it } from "vitest";
import {
  calendarEventFormErrors, dropNotice, parseCreateCalendarEventForm, parseDeleteCalendarEventForm,
  parseUpdateCalendarEventForm, savedDayHref, submittedValues,
} from "../../src/modules/calendar/event-form";

const id = "77777777-7777-4777-8777-777777777777";

function eventForm(overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    householdId: "", day: "2026-12-08", title: "  Wizyta  ", visibility: "private",
    startTime: "", endTime: "", location: "", note: "", ...overrides,
  })) form.set(name, value);
  return form;
}

describe("calendar event forms", () => {
  it("parses a private event with blank optional fields", () => {
    expect(parseCreateCalendarEventForm(eventForm())).toEqual({
      success: true,
      data: {
        householdId: undefined, day: "2026-12-08", title: "Wizyta", visibility: "private",
        startTime: null, endTime: null, location: null, note: null, repeat: null,
      },
    });
  });

  it("parses household context on creation and the target id on update or delete", () => {
    const form = eventForm({ householdId: "dom_1", id, visibility: "shared", startTime: "09:20", endTime: "10:00" });
    expect(parseCreateCalendarEventForm(form)).toMatchObject({ success: true, data: { householdId: "dom_1" } });
    const updated = parseUpdateCalendarEventForm(form);
    expect(updated).toMatchObject({ success: true, data: { id, visibility: "shared", startTime: "09:20", endTime: "10:00" } });
    if (updated.success) expect(updated.data).not.toHaveProperty("householdId");
    expect(parseDeleteCalendarEventForm(form)).toMatchObject({ success: true, data: { id } });
    expect(parseDeleteCalendarEventForm(eventForm({ id: "invalid" })).success).toBe(false);
  });

  it("reports field errors and keeps visibility and household errors on the form", () => {
    const result = parseCreateCalendarEventForm(eventForm({ title: " ", endTime: "10:00", visibility: "shared" }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(calendarEventFormErrors(result.error)).toEqual({
        error: "Wydarzenie wspólne wymaga gospodarstwa.",
        fieldErrors: { title: "Podaj tytuł.", endTime: "Koniec musi być po początku." },
      });
    }
    const foreign = parseCreateCalendarEventForm(eventForm({ householdId: "invalid household" }));
    expect(foreign.success).toBe(false);
    if (!foreign.success) expect(calendarEventFormErrors(foreign.error).error).toBe("Nieprawidłowe gospodarstwo.");
  });

  it("rejects files submitted as text fields", () => {
    const form = eventForm();
    form.set("note", new File(["tekst"], "notatka.txt"));
    const result = parseCreateCalendarEventForm(form);
    expect(result.success).toBe(false);
    if (!result.success) expect(calendarEventFormErrors(result.error).fieldErrors?.note).toBe("Podaj poprawną notatkę.");
  });
});

describe("calendar event forms: repeating", () => {
  it("reads only the fields of the chosen frequency and end", () => {
    const form = eventForm({
      repeat: "weekly", repeatInterval: "2", repeatMonthly: "weekday", repeatEnd: "until", repeatUntil: "2027-06-30",
      repeatCount: "7",
    });
    form.append("repeatWeekdays", "3");
    form.append("repeatWeekdays", "2");
    expect(parseCreateCalendarEventForm(form)).toMatchObject({
      success: true,
      data: { repeat: { frequency: "weekly", interval: 2, weekdays: [2, 3], monthlyMode: null, until: "2027-06-30", count: null } },
    });
    const monthly = eventForm({ day: "2026-12-29", repeat: "monthly", repeatInterval: "1", repeatMonthly: "last_weekday", repeatEnd: "count", repeatCount: "12" });
    expect(parseCreateCalendarEventForm(monthly)).toMatchObject({
      success: true, data: { repeat: { frequency: "monthly", weekdays: null, monthlyMode: "last_weekday", until: null, count: 12 } },
    });
    expect(parseCreateCalendarEventForm(eventForm({ repeat: "", repeatInterval: "x" }))).toMatchObject({ success: true, data: { repeat: null } });
  });

  it("puts repeat errors on their fields", () => {
    const errors = (overrides: Record<string, string>, weekdays: string[] = []) => {
      const form = eventForm({ repeat: "weekly", repeatInterval: "1", repeatEnd: "never", ...overrides });
      for (const weekday of weekdays) form.append("repeatWeekdays", weekday);
      const result = parseCreateCalendarEventForm(form);
      return result.success ? null : calendarEventFormErrors(result.error).fieldErrors;
    };
    expect(errors({ repeatInterval: "0" }, ["2"])).toEqual({ repeatInterval: "Podaj odstęp od 1 do 99." });
    expect(errors({ repeatInterval: "2,5" }, ["2"])).toEqual({ repeatInterval: "Podaj odstęp od 1 do 99." });
    expect(errors({})).toEqual({ repeatWeekdays: "Wybierz co najmniej jeden dzień tygodnia." });
    // 2026-12-08 is a Tuesday.
    expect(errors({}, ["1"])).toEqual({ repeatWeekdays: "Zaznacz też dzień tygodnia, w którym wydarzenie się zaczyna." });
    expect(errors({ repeatEnd: "until", repeatUntil: "2026-12-07" }, ["2"])).toEqual({ repeatUntil: "Koniec powtarzania nie może być przed dniem wydarzenia." });
    expect(errors({ repeatEnd: "until", repeatUntil: "2101-01-01" }, ["2"])).toEqual({ repeatUntil: "Data musi być w latach 2000–2100." });
    expect(errors({ repeatEnd: "count", repeatCount: "1000" }, ["2"])).toEqual({ repeatCount: "Podaj liczbę powtórzeń od 1 do 999." });
    expect(errors({ repeatEnd: "count", repeatCount: "" }, ["2"])).toEqual({ repeatCount: "Podaj liczbę powtórzeń od 1 do 999." });
    expect(errors({ repeat: "monthly", repeatMonthly: "last_weekday" })).toEqual({ repeatMonthly: "„Ostatni” pasuje tylko do dnia z ostatniego tygodnia miesiąca." });
    expect(errors({ repeat: "hourly" })).toEqual({ repeat: "Wybierz, jak często wydarzenie się powtarza." });
  });

  it("parses the occurrence, the scope and the confirmation of an edit or delete", () => {
    const form = eventForm({ id, visibility: "shared", occurrence: "2026-12-15", scope: "following", confirmDrop: "z2026-12-22", revision: "4" });
    expect(parseUpdateCalendarEventForm(form)).toMatchObject({
      success: true, data: { occurrence: "2026-12-15", scope: "following", confirmDrop: "z2026-12-22", revision: 4 },
    });
    expect(parseUpdateCalendarEventForm(eventForm({ id }))).toMatchObject({ success: true, data: { occurrence: null, scope: "all", confirmDrop: undefined, revision: undefined } });
    expect(parseDeleteCalendarEventForm(form)).toEqual({ success: true, data: { id, occurrence: "2026-12-15", scope: "following", revision: 4 } });
    expect(parseDeleteCalendarEventForm(eventForm({ id, scope: "everything" })).success).toBe(false);
  });

  it("asks before dropping changed occurrences, in Polish plural", () => {
    expect(dropNotice(1)).toBe("Ta zmiana cofnie zmiany 1 pojedynczego wydarzenia z tej serii, bo nie pasują do nowego powtarzania albo dnia. Zaznacz potwierdzenie i zapisz jeszcze raz.");
    expect(dropNotice(3, 1)).toContain("cofnie zmiany 3 pojedynczych wydarzeń i przywróci 1 usuniętą datę z tej serii");
    expect(dropNotice(0, 2)).toContain("Ta zmiana przywróci 2 usunięte daty z tej serii");
    expect(dropNotice(0, 12)).toContain("przywróci 12 usuniętych dat");
  });

  it("keeps what was sent for a refused save", () => {
    const form = eventForm({ repeat: "weekly", repeatInterval: "2", scope: "all", repeatEnd: "count", repeatCount: "x" });
    form.append("repeatWeekdays", "1");
    form.append("repeatWeekdays", "3");
    expect(submittedValues(form)).toMatchObject({
      title: "  Wizyta  ", day: "2026-12-08", scope: "all", repeat: "weekly", repeatInterval: "2",
      repeatWeekdays: ["1", "3"], repeatEnd: "count", repeatCount: "x", startTime: "",
    });
  });

  it("reports invalid or impossible days as a field error, never a crash", () => {
    for (const day of ["", "2027-02-29", "2101-01-01"]) {
      const form = eventForm({ day, repeat: "weekly", repeatInterval: "1", repeatEnd: "never" });
      form.append("repeatWeekdays", "1");
      const result = parseCreateCalendarEventForm(form);
      expect(result.success).toBe(false);
      if (!result.success) expect(calendarEventFormErrors(result.error).fieldErrors).toEqual({ day: expect.any(String) });
    }
  });
});

describe("savedDayHref", () => {
  it("keeps only the calendar's view parameters and opens the saved day", () => {
    expect(savedDayHref("/kalendarz?dom=d1&widok=agenda&rodzaje=event&panel=2026-12-01&wydarzenie=x&wystapienie=2026-12-01", "2026-12-08"))
      .toBe("/kalendarz?dom=d1&widok=agenda&rodzaje=event&panel=2026-12-08");
    for (const base of ["https://evil.example/kalendarz?dom=d1", "//evil.example/kalendarz", "/zadania?dom=d1", null, "::"]) {
      expect(savedDayHref(base, "2026-12-08")).toBe("/kalendarz?panel=2026-12-08");
    }
  });
});
