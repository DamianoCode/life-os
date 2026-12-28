import { describe, expect, it } from "vitest";
import { timeInWarsaw } from "../../src/lib/warsaw-date";
import { normalizeNote, noteParts, parseSteps } from "../../src/modules/tasks/details";
import { nextTurn, turnsFrom, whoToken } from "../../src/modules/tasks/rotation";
import { newStepsSchema, newTaskSchema, updateTaskSchema } from "../../src/modules/tasks/validation";

const links = (note: string) => noteParts(note).filter(({ href }) => href).map(({ href }) => href);

describe("notes", () => {
  it("keeps lines, drops the empty ones around and treats blanks as no note", () => {
    expect(normalizeNote("\r\n  \r\n  a\r\n\r\nb  \r\n")).toBe("  a\n\nb");
    expect(normalizeNote(" \r\n ")).toBeNull();
  });

  it("links only https addresses, without the sentence's punctuation, and loses no character", () => {
    const note = "Zob. https://example.com/a?b=1&c=2, (https://example.com/x_(y)) i „https://example.com/z”. http://example.com javascript:alert(1)\nhttps://";
    expect(links(note)).toEqual(["https://example.com/a?b=1&c=2", "https://example.com/x_(y)", "https://example.com/z"]);
    expect(noteParts(note).map(({ text }) => text).join("")).toBe(note);
    expect(links("(patrz https://example.com/a.)")).toEqual(["https://example.com/a"]);
    expect(links('<a href="https://example.com/b">x</a>')).toEqual(["https://example.com/b"]);
    expect(noteParts("bez adresu")).toEqual([{ text: "bez adresu" }]);
  });
});

describe("steps", () => {
  it("reads one step per line, without bullets", () => {
    expect(parseSteps("- Mleko\r\n• Chleb\n\n  - [x] Jajka \n-5 stopni\n2. Masło")).toEqual(["Mleko", "Chleb", "Jajka", "-5 stopni", "2. Masło"]);
  });

  it("limits their number and length", () => {
    const taskId = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";
    const ok = (steps: string) => newStepsSchema.safeParse({ taskId, steps }).success;
    expect([ok("a".repeat(160)), ok("a".repeat(161)), ok("a\n".repeat(50)), ok("a\n".repeat(51)), ok(" \n ")]).toEqual([true, false, true, false, false]);
  });
});

describe("turns", () => {
  const queue = (...left: string[]) => ["a", "b", "c"].map((userId) => ({ userId, active: !left.includes(userId) }));

  it("starts with the person whose turn it is and passes over those who left", () => {
    const from = (people: ReturnType<typeof queue>, now: string | null) => turnsFrom(people, now).map(({ userId }) => userId);
    expect(from(queue(), "b")).toEqual(["b", "c", "a"]);
    expect(from(queue("b"), "b")).toEqual(["c", "a"]);
    expect(from(queue(), null)).toEqual(["a", "b", "c"]);
    expect(from(queue("a", "b", "c"), "b")).toEqual([]);
  });

  it("gives the next one", () => {
    expect([nextTurn(queue(), "a"), nextTurn(queue(), "c"), nextTurn(queue("b"), "a"), nextTurn(queue("b"), "b")]).toEqual(["b", "a", "c", "a"]);
    expect([nextTurn(queue("b", "c"), "a"), nextTurn(queue("a", "b", "c"), "a")]).toEqual(["a", null]);
  });

  it("tells a person from turns", () => {
    expect([whoToken([], null), whoToken([], "a"), whoToken(["a"], "a"), whoToken(["b", "a"], "b")]).toEqual(["", "a", "*a", "*b,a"]);
  });
});

describe("time and note input", () => {
  it("accepts whole minutes of a day and an empty field", () => {
    const time = (plannedTime: string) => newTaskSchema.safeParse({ scope: "personal", title: "x", plannedFor: "2026-12-10", plannedTime });
    expect(time("09:05").data).toMatchObject({ plannedTime: "09:05" });
    expect(time("").data).toMatchObject({ plannedTime: null });
    for (const wrong of ["24:00", "9:05", "09:05:30", "rano"]) expect(time(wrong).success).toBe(false);
  });

  it("counts a note after its line ends are made one character", () => {
    const note = (value: string) => updateTaskSchema.safeParse({ id: "4e910675-59a0-4bdf-9740-fe3bd827ecd5", title: "x", plannedFor: "", note: value });
    expect(note(`a\r\n`.repeat(999) + "ab").data?.note).toHaveLength(2000);
    expect(note("a".repeat(2001)).success).toBe(false);
  });

  it("reads the Warsaw clock in summer and winter", () => {
    expect([timeInWarsaw(new Date("2026-07-01T22:05:00Z")), timeInWarsaw(new Date("2026-12-01T08:00:00Z"))]).toEqual(["00:05", "09:00"]);
  });
});
