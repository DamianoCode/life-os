import { describe, expect, it } from "vitest";
import { taskCount, taskDateLabel } from "../../src/app/_tasks/task-dates";

describe("task date labels", () => {
  const today = "2026-12-09"; // Wednesday

  it("uses words around today", () => {
    expect(taskDateLabel("2026-12-08", today)).toBe("wczoraj");
    expect(taskDateLabel("2026-12-09", today)).toBe("dziś");
    expect(taskDateLabel("2026-12-10", today)).toBe("jutro");
  });

  it("names the weekday for the next few days", () => {
    expect(taskDateLabel("2026-12-11", today)).toBe("piątek");
    expect(taskDateLabel("2026-12-15", today)).toBe("wtorek");
  });

  it("falls back to a date, with the year only when it differs", () => {
    expect(taskDateLabel("2026-12-16", today)).toBe("16 grudnia");
    expect(taskDateLabel("2026-12-01", today)).toBe("1 grudnia");
    expect(taskDateLabel("2027-01-04", today)).toBe("4 stycznia 2027");
    expect(taskDateLabel("2026-12-31", "2027-01-01")).toBe("wczoraj");
  });

  it("counts tasks with Polish plurals", () => {
    expect([1, 2, 4, 5, 12, 22, 25, 112].map(taskCount)).toEqual([
      "1 zadanie", "2 zadania", "4 zadania", "5 zadań", "12 zadań", "22 zadania", "25 zadań", "112 zadań",
    ]);
  });
});
