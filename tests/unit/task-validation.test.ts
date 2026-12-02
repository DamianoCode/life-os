import { describe, expect, it } from "vitest";
import { newTaskSchema, taskStatusSchema } from "../../src/modules/tasks/validation";

describe("task input", () => {
  it("trims a title and keeps the optional date unset", () => {
    expect(newTaskSchema.parse({ scope: "personal", title: " Odebrać paczkę ", plannedFor: "" }))
      .toEqual({ scope: "personal", title: "Odebrać paczkę", plannedFor: null });
  });

  it("rejects a household id attached to a personal task", () => {
    expect(newTaskSchema.safeParse({
      scope: "personal", title: "Prywatne", plannedFor: "", householdId: "another-home",
    }).success).toBe(false);
  });

  it("rejects a nonexistent calendar day", () => {
    expect(newTaskSchema.safeParse({
      scope: "household", householdId: "dom-1", title: "Zadanie", plannedFor: "2026-02-29",
    }).success).toBe(false);
  });

  it("accepts only supported explicit status changes", () => {
    expect(taskStatusSchema.safeParse({
      id: "4e910675-59a0-4bdf-9740-fe3bd827ecd5", status: "IN_PROGRESS",
    }).success).toBe(false);
  });
});
