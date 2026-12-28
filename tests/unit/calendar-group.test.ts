import { describe, expect, it } from "vitest";
import {
  filterKinds, formatExpenseTotal, groupByDay, parseKindsParam, previewByDay, sortDayItems, visibleForCell,
} from "../../src/modules/calendar/group";
import { calendarKinds, type CalendarItem } from "../../src/modules/calendar/types";

const day = "2026-12-08";
const base = (id: string, title = id, date = day) => ({ id, date, title, href: `/x/${id}`, private: false });

const event = (id: string, time: string | null, extra: { title?: string; endTime?: string | null; date?: string } = {}): CalendarItem => ({
  ...base(id, extra.title ?? id, extra.date), kind: "event", time, endTime: extra.endTime ?? null, location: null, occurrence: null,
});
const task = (id: string, done = false, date = day): CalendarItem => ({
  ...base(id, id, date), kind: "task", time: null, done, shared: false, assigneeName: null, repeats: false, forecast: false,
});
const meal = (id: string, slot: "sniadanie" | "obiad" | "kolacja" | "przekaska"): CalendarItem => ({
  ...base(id), kind: "meal", time: null, slot, recipeId: null, servings: 2,
});
const expiry = (id: string, title = id): CalendarItem => ({ ...base(id, title), kind: "expiry", time: null, quantity: 1, unit: "szt" });
const expenses = (id: string, date = day): CalendarItem => ({
  ...base(id, "Wydatki", date), kind: "expenses", time: null, totalMinor: "18450", count: 3,
});

const ids = (items: readonly CalendarItem[]) => items.map((item) => item.id);

describe("sortDayItems / groupByDay ordering", () => {
  it("orders every kind inside a day", () => {
    const mixed = [
      expenses("spend"),
      expiry("milk", "Mleko"),
      meal("dinner", "kolacja"),
      task("t-done-1", true),
      event("allday-b", null, { title: "Urodziny" }),
      task("t-open-1"),
      meal("snack", "przekaska"),
      event("e-10", "10:00"),
      expiry("bread", "Chleb"),
      meal("breakfast", "sniadanie"),
      task("t-done-2", true),
      event("allday-a", null, { title: "Imieniny" }),
      task("t-open-2"),
      event("e-08", "08:30"),
      meal("lunch", "obiad"),
    ];
    expect(ids(groupByDay(mixed, [day]).get(day)!)).toEqual([
      "e-08", "e-10",
      "allday-a", "allday-b",
      "t-open-1", "t-open-2", "t-done-1", "t-done-2",
      "breakfast", "lunch", "dinner", "snack",
      "bread", "milk",
      "spend",
    ]);
  });

  it("puts tasks with a time first in their rank, by the time", () => {
    const timed = (id: string, time: string, done = false): CalendarItem => ({ ...task(id, done), time } as CalendarItem);
    expect(ids(sortDayItems([task("a"), timed("evening", "18:00"), timed("done", "06:00", true), task("b"), timed("morning", "07:30")])))
      .toEqual(["morning", "evening", "a", "b", "done"]);
  });

  it("breaks timed-event ties by end time, then title", () => {
    const items = [
      event("late-end", "09:00", { endTime: "11:00", title: "A" }),
      event("b", "09:00", { endTime: "10:00", title: "Basen" }),
      event("a", "09:00", { endTime: "10:00", title: "Angielski" }),
    ];
    expect(ids(sortDayItems(items))).toEqual(["a", "b", "late-end"]);
  });

  it("sorts titles the Polish way", () => {
    expect(ids(sortDayItems([expiry("z", "Żurek"), expiry("s", "Śmietana"), expiry("t", "Twaróg")]))).toEqual(["s", "t", "z"]);
  });

  it("keeps the input order of tasks within open and done", () => {
    const items = [task("c"), task("a", true), task("b"), task("d", true)];
    expect(ids(sortDayItems(items))).toEqual(["c", "b", "a", "d"]);
  });

  it("does not mutate its input", () => {
    const items = [expenses("x"), event("y", "08:00")];
    sortDayItems(items);
    expect(ids(items)).toEqual(["x", "y"]);
  });
});

describe("groupByDay", () => {
  it("has an entry for every day in order, empty ones included", () => {
    const days = ["2026-12-07", "2026-12-08", "2026-12-09"];
    const grouped = groupByDay([task("a", false, "2026-12-09")], days);
    expect([...grouped.keys()]).toEqual(days);
    expect(grouped.get("2026-12-07")).toEqual([]);
    expect(grouped.get("2026-12-08")).toEqual([]);
    expect(ids(grouped.get("2026-12-09")!)).toEqual(["a"]);
  });

  it("drops items outside the days", () => {
    const grouped = groupByDay([task("in"), task("before", false, "2026-12-01"), expenses("after", "2027-01-01")], [day]);
    expect(grouped.size).toBe(1);
    expect(ids(grouped.get(day)!)).toEqual(["in"]);
  });

  it("is empty for no days", () => {
    expect(groupByDay([task("a")], []).size).toBe(0);
  });
});

describe("visibleForCell", () => {
  const items = (count: number) => Array.from({ length: count }, (_, index) => task(`t${index}`));

  it("shows everything up to the limit", () => {
    expect(visibleForCell([])).toEqual({ shown: [], more: 0 });
    expect(ids(visibleForCell(items(3)).shown)).toEqual(["t0", "t1", "t2"]);
    expect(visibleForCell(items(3)).more).toBe(0);
  });

  it("shows limit − 1 items and +N once there are more", () => {
    expect(ids(visibleForCell(items(4)).shown)).toEqual(["t0", "t1"]);
    expect(visibleForCell(items(4)).more).toBe(2);
    expect(visibleForCell(items(10)).more).toBe(8);
    const custom = visibleForCell(items(6), 5);
    expect(ids(custom.shown)).toEqual(["t0", "t1", "t2", "t3"]);
    expect(custom.more).toBe(2);
  });

  it("never exceeds the limit in rows", () => {
    for (let count = 0; count <= 8; count += 1) {
      for (let limit = 1; limit <= 4; limit += 1) {
        const { shown, more } = visibleForCell(items(count), limit);
        expect(shown.length + (more > 0 ? 1 : 0)).toBeLessThanOrEqual(limit);
        expect(shown.length + more).toBe(count);
      }
    }
  });

  it("with limit 1 shows only +N when there is more than one item", () => {
    expect(visibleForCell(items(1), 1)).toEqual({ shown: [items(1)[0]], more: 0 });
    expect(visibleForCell(items(2), 1)).toEqual({ shown: [], more: 2 });
  });

  it("rejects a non-positive limit", () => {
    expect(() => visibleForCell(items(2), 0)).toThrow(RangeError);
  });
});

describe("previewByDay", () => {
  const later = "2026-12-10";
  const tomorrow = "2026-12-09";

  it("groups items by day in date and display order, skipping empty days", () => {
    const items = [task("late", false, later), task("done", true), event("e", "09:00"), event("x", null, { date: later }), task("t")];
    const { days, more } = previewByDay(items, 8);
    expect(days.map(({ date, items: dayItems }) => [date, ids(dayItems)])).toEqual([
      [day, ["e", "t", "done"]],
      [later, ["x", "late"]],
    ]);
    expect(more).toBe(0);
  });

  it("caps the total and counts the rest, never leaving a day without rows", () => {
    const items = [
      ...Array.from({ length: 5 }, (_, index) => task(`a${index}`)),
      ...Array.from({ length: 5 }, (_, index) => task(`b${index}`, false, tomorrow)),
      task("c", false, later),
    ];
    const { days, more } = previewByDay(items, 8);
    expect(days.map(({ date, items: dayItems }) => [date, dayItems.length])).toEqual([[day, 5], [tomorrow, 3]]);
    expect(more).toBe(3);
  });

  it("keeps the input order of tasks within a day and returns nothing for no items", () => {
    expect(ids(previewByDay([task("c"), task("a"), task("b")], 2).days[0].items)).toEqual(["c", "a"]);
    expect(previewByDay([], 8)).toEqual({ days: [], more: 0 });
  });

  it.each([0, -1, 1.5])("rejects limit %s", (limit) => {
    expect(() => previewByDay([], limit)).toThrow(RangeError);
  });
});

describe("parseKindsParam / filterKinds", () => {
  it("means all kinds when missing, empty or unknown", () => {
    for (const value of [undefined, null, "", ",", "foo,bar", 5]) {
      expect([...parseKindsParam(value)]).toEqual([...calendarKinds]);
    }
  });

  it("reads a comma list and ignores unknown or duplicate entries", () => {
    expect([...parseKindsParam("event,task")]).toEqual(["event", "task"]);
    expect([...parseKindsParam("meal, foo ,meal,expenses")]).toEqual(["meal", "expenses"]);
    expect([...parseKindsParam("EVENT,expiry")]).toEqual(["expiry"]);
  });

  it("uses the first value of a repeated parameter", () => {
    expect([...parseKindsParam(["task", "meal"])]).toEqual(["task"]);
  });

  it("filters by kind, keeping input order", () => {
    const items = [expenses("x"), task("t"), meal("m", "obiad"), event("e", null)];
    expect(ids(filterKinds(items, parseKindsParam("task,event")))).toEqual(["t", "e"]);
    expect(ids(filterKinds(items, parseKindsParam(undefined)))).toEqual(["x", "t", "m", "e"]);
  });
});

describe("formatExpenseTotal", () => {
  const plain = (text: string) => text.replace(/\s/g, " ");

  it("formats minor units as Polish złoty", () => {
    expect(plain(formatExpenseTotal("18450"))).toBe("184,50 zł");
    expect(plain(formatExpenseTotal("5"))).toBe("0,05 zł");
    expect(plain(formatExpenseTotal("123456789"))).toBe("1 234 567,89 zł");
  });

  it("handles totals beyond the safe integer range", () => {
    expect(plain(formatExpenseTotal("900719925474099312"))).toBe("9 007 199 254 740 993,12 zł");
  });
});
