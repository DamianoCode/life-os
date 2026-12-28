import { describe, expect, it, vi } from "vitest";
import { nearestOccurrence, type RepeatRule } from "../../src/modules/calendar/recurrence";
import type { KeyValueStorage } from "../../src/modules/kitchen/changes/queue";
import { handleSearchPost } from "../../src/modules/search/http";
import { clearRecent, hasRecent, readRecent, recentKey, recentSize, rememberHit } from "../../src/modules/search/recent";
import { noResults, searchHref } from "../../src/modules/search/types";

vi.mock("../../src/modules/search/service", () => ({ SearchAccessError: class SearchAccessError extends Error {} }));

function memory(): KeyValueStorage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, key: (index) => [...values.keys()][index] ?? null, getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); },
  };
}

describe("the nearest occurrence", () => {
  const weekly: RepeatRule = { frequency: "weekly", interval: 1, weekdays: [1], monthlyMode: null, until: null, count: null };
  const series = (rule: RepeatRule | null, day = "2026-01-05") => ({ day, startTime: null, endTime: null, title: "Basen", location: null, note: null, rule });
  const today = "2026-12-09";

  it("is the next one, or the last when nothing is left", () => {
    expect(nearestOccurrence(series(weekly), [], today)?.day).toBe("2026-12-14");
    expect(nearestOccurrence(series(weekly), [], "2026-12-14")?.day).toBe("2026-12-14");
    expect(nearestOccurrence(series({ ...weekly, until: "2026-03-01" }), [], today)?.day).toBe("2026-02-23");
    expect(nearestOccurrence(series(null), [], today)?.day).toBe("2026-01-05");
    expect(nearestOccurrence(series(weekly, "2031-01-06"), [], today)?.day).toBe("2031-01-06");
  });

  it("respects cancelled and moved ones, and can look only at changed ones", () => {
    const moved = { occurrenceDay: "2026-12-14", cancelled: false as const, day: "2026-12-16", startTime: null, endTime: null, title: "Zawody", location: null, note: null };
    expect(nearestOccurrence(series(weekly), [{ occurrenceDay: "2026-12-14", cancelled: true }], today)?.day).toBe("2026-12-21");
    expect(nearestOccurrence(series(weekly), [moved], today)).toMatchObject({ day: "2026-12-16", occurrence: "2026-12-14" });
    expect(nearestOccurrence(series(weekly), [{ ...moved, occurrenceDay: "2026-02-02", day: "2026-02-03" }], today, ({ title }) => title === "Zawody")?.day).toBe("2026-02-03");
    expect(nearestOccurrence(series(null), [{ occurrenceDay: "2026-01-05", cancelled: true }], today)).toBeNull();
  });
});

describe("recently opened", () => {
  const hit = (id: string) => ({ kind: "task" as const, id, title: `Zadanie ${id}`, href: `/zadania?zadanie=${id}` });

  it("keeps the last few, newest first, per account and household", () => {
    const storage = memory();
    for (const id of ["1", "2", "3", "4", "5", "6", "7", "2"]) rememberHit(storage, recentKey("a", "dom"), hit(id));
    expect(readRecent(storage, recentKey("a", "dom")).map(({ id }) => id)).toEqual(["2", "7", "6", "5", "4", "3"]);
    expect(recentSize).toBe(6);
    expect(readRecent(storage, recentKey("a"))).toEqual([]);
    rememberHit(storage, recentKey("b", "dom"), hit("1"));
    clearRecent(storage, "a");
    expect(readRecent(storage, recentKey("a", "dom"))).toEqual([]);
    expect(hasRecent(storage)).toBe(true);
  });

  it("ignores what it did not write", () => {
    const storage = memory();
    const key = recentKey("a");
    for (const stored of ["{", "7", '[{"kind":"task"}]', JSON.stringify([{ ...hit("1"), href: "//obcy.example" }]), JSON.stringify([{ ...hit("1"), href: "javascript:1" }])]) {
      storage.setItem(key, stored);
      expect(readRecent(storage, key)).toEqual([]);
    }
  });
});

describe("POST /szukaj/wyniki", () => {
  const find = vi.fn(async () => noResults);
  function post(body: unknown, headers: Record<string, string> = {}, userId: string | null = "ja") {
    const text = JSON.stringify(body);
    return handleSearchPost(new Request("http://localhost/szukaj/wyniki", {
      method: "POST", body: text, headers: { host: "localhost", origin: "http://localhost", "content-length": String(Buffer.byteLength(text)), ...headers },
    }), { userId: async () => userId, find });
  }
  const valid = { text: "mleko", householdId: null, kind: null };

  it("checks the origin, the session, the size and the body before searching", async () => {
    expect((await post(valid, { origin: "https://obcy.example" })).status).toBe(403);
    expect((await post(valid, {}, null)).status).toBe(401);
    expect((await post(valid, { "content-length": "99999" })).status).toBe(413);
    for (const body of [{}, { ...valid, text: "x".repeat(121) }, { ...valid, kind: "user" }, { ...valid, userId: "x" }]) expect((await post(body)).status).toBe(400);
    expect(find).not.toHaveBeenCalled();
    const answer = await post(valid);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(find).toHaveBeenCalledWith("ja", { text: "mleko", householdId: undefined, kind: null });
  });

  it("refuses someone else's household", async () => {
    const { SearchAccessError } = await import("../../src/modules/search/service");
    find.mockRejectedValueOnce(new SearchAccessError());
    expect((await post({ ...valid, householdId: "obcy" })).status).toBe(403);
  });
});

it("builds the page's address", () => {
  expect(searchHref({})).toBe("/szukaj");
  expect(searchHref({ householdId: "d", text: "żółw & co", kind: "bill", shown: 60 })).toBe("/szukaj?dom=d&q=%C5%BC%C3%B3%C5%82w+%26+co&rodzaj=oplaty&ile=60");
});
