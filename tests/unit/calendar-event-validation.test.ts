import { describe, expect, it } from "vitest";
import { createCalendarEventSchema, updateCalendarEventSchema } from "../../src/modules/calendar/event-validation";

const event = { day: "2028-02-29", title: "  Wizyta  " };
const id = "77777777-7777-4777-8777-777777777777";

describe("calendar event validation", () => {
  it("trims text, normalizes absent values and defaults visibility from the household", () => {
    expect(createCalendarEventSchema.parse({ ...event, location: "  ", note: "  Zabierz dokumenty  " })).toEqual({
      day: event.day, title: "Wizyta", location: null, note: "Zabierz dokumenty",
      startTime: null, endTime: null, householdId: undefined, visibility: "private", repeat: null,
    });
    expect(createCalendarEventSchema.parse({ ...event, householdId: "home" }).visibility).toBe("shared");
    expect(createCalendarEventSchema.parse({ ...event, householdId: "home", visibility: "private" }).visibility)
      .toBe("private");
    expect(createCalendarEventSchema.safeParse({ ...event, visibility: "shared" })).toMatchObject({
      success: false, error: { issues: [{ path: ["visibility"], message: "Wydarzenie wspólne wymaga gospodarstwa." }] },
    });
  });

  it.each(["1999-12-31", "2026-02-29", "2101-01-01"])("rejects invalid or out-of-range date %s", (day) => {
    expect(createCalendarEventSchema.safeParse({ ...event, day }).success).toBe(false);
  });

  it.each(["24:00", "12:60", "8:00", "09:15:00", "09:15Z"])("rejects invalid time %s", (startTime) => {
    expect(createCalendarEventSchema.safeParse({ ...event, startTime }).success).toBe(false);
  });

  it("accepts a start by itself or an end later on the same day", () => {
    expect(createCalendarEventSchema.parse({ ...event, startTime: "00:00" }).endTime).toBeNull();
    expect(updateCalendarEventSchema.parse({ ...event, id, visibility: "shared", startTime: "00:00", endTime: "23:59" }))
      .toMatchObject({ startTime: "00:00", endTime: "23:59" });
  });

  it.each([undefined, "09:15", "09:16"])("rejects end at 09:15 when start is %s", (startTime) => {
    const data = { ...event, startTime, endTime: "09:15", visibility: "private" };
    for (const result of [createCalendarEventSchema.safeParse(data), updateCalendarEventSchema.safeParse({ ...data, id })]) {
      expect(result).toMatchObject({
        success: false, error: { issues: [{ path: ["endTime"], message: "Koniec musi być po początku." }] },
      });
    }
  });

  it("enforces text limits and rejects a blank title", () => {
    for (const data of [{ title: " " }, { title: "x".repeat(121) }, { location: "x".repeat(121) }, { note: "x".repeat(501) }]) {
      expect(createCalendarEventSchema.safeParse({ ...event, ...data }).success).toBe(false);
    }
    expect(createCalendarEventSchema.safeParse({
      ...event, title: "x".repeat(120), location: "x".repeat(120), note: "x".repeat(500),
    }).success).toBe(true);
  });
});
