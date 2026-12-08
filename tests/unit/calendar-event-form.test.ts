import { describe, expect, it } from "vitest";
import {
  calendarEventFormErrors, parseCalendarEventId, parseCreateCalendarEventForm, parseUpdateCalendarEventForm,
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
        startTime: null, endTime: null, location: null, note: null,
      },
    });
  });

  it("parses household context on creation and the target id on update or delete", () => {
    const form = eventForm({ householdId: "dom_1", id, visibility: "shared", startTime: "09:20", endTime: "10:00" });
    expect(parseCreateCalendarEventForm(form)).toMatchObject({ success: true, data: { householdId: "dom_1" } });
    const updated = parseUpdateCalendarEventForm(form);
    expect(updated).toMatchObject({ success: true, data: { id, visibility: "shared", startTime: "09:20", endTime: "10:00" } });
    if (updated.success) expect(updated.data).not.toHaveProperty("householdId");
    expect(parseCalendarEventId(form)).toEqual({ success: true, data: id });
    expect(parseCalendarEventId(eventForm({ id: "invalid" })).success).toBe(false);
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
