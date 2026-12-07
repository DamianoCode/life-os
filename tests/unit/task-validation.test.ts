import { describe, expect, it } from "vitest";
import { deleteTaskSchema, newTaskSchema, taskStatusSchema, updateTaskSchema } from "../../src/modules/tasks/validation";

const taskId = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";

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

  it("only accepts an assignee field on a new household task", () => {
    const values = { title: "Zadanie", plannedFor: "", assignedUserId: "member-1" };
    expect(newTaskSchema.parse({ ...values, scope: "household", householdId: "dom-1" }))
      .toMatchObject({ assignedUserId: "member-1" });
    expect(newTaskSchema.safeParse({ ...values, scope: "personal" }).success).toBe(false);
    expect(newTaskSchema.safeParse({ ...values, scope: "personal", assignedUserId: null }).success).toBe(false);
  });

  it("normalizes an empty assignee field on a new household task", () => {
    const input = { scope: "household", householdId: "dom-1", title: "Zadanie", plannedFor: "", assignedUserId: "" };
    expect(newTaskSchema.parse(input)).toMatchObject({ assignedUserId: null });
  });

  it("rejects a nonexistent calendar day", () => {
    expect(newTaskSchema.safeParse({
      scope: "household", householdId: "dom-1", title: "Zadanie", plannedFor: "2026-02-29",
    }).success).toBe(false);
  });

  it("accepts only supported explicit status changes", () => {
    expect(taskStatusSchema.safeParse({ id: taskId, status: "IN_PROGRESS" }).success).toBe(false);
  });

  it("keeps an omitted assignee distinct from clearing it on update", () => {
    const input = { id: taskId, title: " Zmienione ", plannedFor: "" };
    expect(updateTaskSchema.parse(input)).toEqual({ id: taskId, title: "Zmienione", plannedFor: null });
    expect(updateTaskSchema.parse({ ...input, assignedUserId: "" }))
      .toEqual({ id: taskId, title: "Zmienione", plannedFor: null, assignedUserId: null });
    expect(updateTaskSchema.parse({ ...input, plannedFor: null, assignedUserId: null }))
      .toEqual({ id: taskId, title: "Zmienione", plannedFor: null, assignedUserId: null });
  });

  it("rejects invalid update values and scope changes", () => {
    const input = { id: taskId, title: "Zmienione", plannedFor: "2026-12-10" };
    for (const invalid of [
      { id: "task-1" }, { title: " " }, { title: "a".repeat(161) }, { plannedFor: "2026-02-29" },
      { assignedUserId: "invalid ID" }, { taskListId: taskId },
    ]) {
      expect(updateTaskSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
    }
  });

  it("accepts only a valid task id for deletion", () => {
    expect(deleteTaskSchema.parse({ id: taskId })).toEqual({ id: taskId });
    expect(deleteTaskSchema.safeParse({ id: "task-1" }).success).toBe(false);
    expect(deleteTaskSchema.safeParse({ id: taskId, title: "Zadanie" }).success).toBe(false);
  });
});
