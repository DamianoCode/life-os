import { describe, expect, it } from "vitest";
import { addDays, agendaTasks, endOfIsoWeek, groupTasks, taskGroupOf, type TaskStatus } from "../../src/modules/tasks/grouping";

type Row = { id: string; status: TaskStatus; plannedFor: string | null };
const todo = (id: string, plannedFor: string | null, status: TaskStatus = "TODO"): Row => ({ id, status, plannedFor });
const groupOf = (plannedFor: string | null, today: string, status: TaskStatus = "TODO") =>
  taskGroupOf({ status, plannedFor }, today);

describe("task date helpers", () => {
  it("adds days across month, year and DST boundaries in UTC", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("finds the Sunday ending the ISO week", () => {
    expect(endOfIsoWeek("2026-12-07")).toBe("2026-12-13"); // Monday
    expect(endOfIsoWeek("2026-12-12")).toBe("2026-12-13"); // Saturday
    expect(endOfIsoWeek("2026-12-13")).toBe("2026-12-13"); // Sunday
    expect(endOfIsoWeek("2026-12-30")).toBe("2027-01-03"); // across the year
  });

  it("rejects malformed or impossible dates", () => {
    expect(() => groupTasks([], "2026-12-7")).toThrow(RangeError);
    expect(() => groupTasks([], "2026-02-30")).toThrow(RangeError);
    expect(() => agendaTasks([], "jutro")).toThrow(RangeError);
  });
});

describe("taskGroupOf on Wednesday 2026-12-09", () => {
  const today = "2026-12-09";
  it.each([
    ["2026-11-30", "overdue"],
    ["2026-12-08", "overdue"],
    ["2026-12-09", "today"],
    ["2026-12-10", "tomorrow"],
    ["2026-12-11", "week"],
    ["2026-12-13", "week"],
    ["2026-12-14", "later"],
    ["2027-03-01", "later"],
    [null, "unscheduled"],
  ] as const)("plannedFor %s → %s", (plannedFor, group) => {
    expect(groupOf(plannedFor, today)).toBe(group);
  });

  it("treats IN_PROGRESS as not done", () => {
    expect(groupOf("2026-12-08", today, "IN_PROGRESS")).toBe("overdue");
    expect(groupOf("2026-12-09", today, "IN_PROGRESS")).toBe("today");
    expect(groupOf(null, today, "IN_PROGRESS")).toBe("unscheduled");
  });

  it("puts every DONE task in done regardless of date", () => {
    expect(groupOf("2026-12-01", today, "DONE")).toBe("done");
    expect(groupOf("2026-12-09", today, "DONE")).toBe("done");
    expect(groupOf("2027-01-01", today, "DONE")).toBe("done");
    expect(groupOf(null, today, "DONE")).toBe("done");
  });
});

describe("week group at the end of the week", () => {
  it("is empty on Saturday: tomorrow is Sunday, Monday is later", () => {
    expect(groupOf("2026-12-13", "2026-12-12")).toBe("tomorrow");
    expect(groupOf("2026-12-14", "2026-12-12")).toBe("later");
  });

  it("is empty on Sunday: tomorrow is next Monday, rest of next week is later", () => {
    expect(groupOf("2026-12-14", "2026-12-13")).toBe("tomorrow");
    expect(groupOf("2026-12-15", "2026-12-13")).toBe("later");
    expect(groupTasks([todo("a", "2026-12-15"), todo("b", "2026-12-20")], "2026-12-13").map((g) => g.id)).toEqual(["later"]);
  });

  it("runs from Monday's day-after-tomorrow up to Sunday", () => {
    expect(groupOf("2026-12-09", "2026-12-07")).toBe("week");
    expect(groupOf("2026-12-13", "2026-12-07")).toBe("week");
    expect(groupOf("2026-12-14", "2026-12-07")).toBe("later");
  });
});

describe("calendar boundaries", () => {
  it("handles month ends", () => {
    expect(groupOf("2026-02-28", "2026-03-01")).toBe("overdue");
    expect(groupOf("2026-03-01", "2026-02-28")).toBe("tomorrow");
    expect(groupOf("2026-03-01", "2026-02-26")).toBe("week"); // Thursday → Sunday
  });

  it("handles the year boundary", () => {
    const today = "2026-12-30"; // Wednesday
    expect(groupOf("2026-12-29", today)).toBe("overdue");
    expect(groupOf("2026-12-31", today)).toBe("tomorrow");
    expect(groupOf("2027-01-01", today)).toBe("week");
    expect(groupOf("2027-01-03", today)).toBe("week");
    expect(groupOf("2027-01-04", today)).toBe("later");
    expect(groupOf("2026-12-31", "2027-01-01")).toBe("overdue");
  });

  it("is unaffected by the spring DST change (2026-03-29)", () => {
    const today = "2026-03-27"; // Friday
    expect(groupOf("2026-03-28", today)).toBe("tomorrow");
    expect(groupOf("2026-03-29", today)).toBe("week");
    expect(groupOf("2026-03-30", today)).toBe("later");
    expect(groupOf("2026-03-30", "2026-03-29")).toBe("tomorrow");
  });

  it("is unaffected by the autumn DST change (2026-10-25)", () => {
    const today = "2026-10-23"; // Friday
    expect(groupOf("2026-10-24", today)).toBe("tomorrow");
    expect(groupOf("2026-10-25", today)).toBe("week");
    expect(groupOf("2026-10-26", today)).toBe("later");
    expect(groupOf("2026-10-26", "2026-10-25")).toBe("tomorrow");
  });
});

describe("groupTasks", () => {
  const today = "2026-12-09";

  it("returns groups in agenda order with ids and Polish labels, omitting empty ones", () => {
    const rows = [
      todo("done", "2026-12-01", "DONE"),
      todo("none", null),
      todo("later", "2027-01-15"),
      todo("week", "2026-12-12"),
      todo("tomorrow", "2026-12-10"),
      todo("today", "2026-12-09", "IN_PROGRESS"),
      todo("overdue", "2026-12-01"),
    ];
    const groups = groupTasks(rows, today);
    expect(groups.map(({ id, label }) => [id, label])).toEqual([
      ["overdue", "Zaległe"],
      ["today", "Dziś"],
      ["tomorrow", "Jutro"],
      ["week", "Ten tydzień"],
      ["later", "Później"],
      ["unscheduled", "Bez terminu"],
      ["done", "Ukończone"],
    ]);
    expect(groups.map((g) => g.tasks.map((t) => t.id))).toEqual([
      ["overdue"], ["today"], ["tomorrow"], ["week"], ["later"], ["none"], ["done"],
    ]);
  });

  it("omits empty groups and returns [] for no rows", () => {
    expect(groupTasks([], today)).toEqual([]);
    expect(groupTasks([todo("a", null)], today).map((g) => g.id)).toEqual(["unscheduled"]);
  });

  it("preserves input order within a group and passes extra fields through", () => {
    const rows = [
      todo("z", "2026-12-09"),
      todo("x", "2026-12-01"),
      todo("a", "2026-12-09", "IN_PROGRESS"),
      todo("m", "2026-12-09"),
      todo("b", "2026-11-01"),
    ];
    const groups = groupTasks(rows, today);
    expect(groups.find((g) => g.id === "today")!.tasks.map((t) => t.id)).toEqual(["z", "a", "m"]);
    expect(groups.find((g) => g.id === "overdue")!.tasks.map((t) => t.id)).toEqual(["x", "b"]);
    expect(groups[1].tasks[0]).toBe(rows[0]);
  });
});

describe("agendaTasks", () => {
  const today = "2026-12-09";
  const rows = [
    todo("today-1", "2026-12-09"),
    todo("overdue-1", "2026-12-08", "IN_PROGRESS"),
    todo("done", "2026-12-08", "DONE"),
    todo("tomorrow", "2026-12-10"),
    todo("none", null),
    todo("today-2", "2026-12-09", "IN_PROGRESS"),
    todo("overdue-2", "2026-11-01"),
  ];

  it("returns overdue then today, each in input order, skipping DONE and other groups", () => {
    expect(agendaTasks(rows, today).map((t) => t.id)).toEqual(["overdue-1", "overdue-2", "today-1", "today-2"]);
  });

  it("applies the limit after ordering", () => {
    expect(agendaTasks(rows, today, 3).map((t) => t.id)).toEqual(["overdue-1", "overdue-2", "today-1"]);
    expect(agendaTasks(rows, today, 10)).toHaveLength(4);
    expect(agendaTasks(rows, today, 0)).toEqual([]);
  });
});
