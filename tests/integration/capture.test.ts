import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureKeys } from "../../src/db/capture-schema";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { listMonthExpenses } from "../../src/modules/budget/expenses";
import { listEventCalendarItems } from "../../src/modules/calendar/events";
import type { SaveEntry } from "../../src/modules/capture/protocol";
import { saveCaptureEntries } from "../../src/modules/capture/save";
import { listPantryItems } from "../../src/modules/pantry/service";
import { listTasks } from "../../src/modules/tasks/service";

async function account(name: string) {
  const result = await auth.api.signUpEmail({ body: { name, email: `${randomUUID()}@example.test`, password: randomUUID() }, returnHeaders: true });
  return { id: result.response.user.id, headers: new Headers({ cookie: result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") }) };
}

describe("saving from Dodaj cokolwiek", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  const today = todayInWarsaw();

  beforeAll(async () => {
    [owner, stranger] = await Promise.all([account("Iga testowa"), account("Gość testowy")]);
    const created = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom wpisów", slug: randomUUID() } });
    if (!created) throw new Error("Missing test household");
    home = created.id;
  }, 20_000);
  afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

  const task = (title: string, data = {}): SaveEntry => ({ id: randomUUID(), kind: "task", data: { scope: "personal", title, plannedFor: today, plannedTime: "", repeat: null, ...data } });
  const event = (title: string, data = {}): SaveEntry => ({ id: randomUUID(), kind: "event", data: { householdId: home, visibility: "shared", title, day: today, startTime: "17:00", endTime: null, repeat: null, ...data } });
  const expense = (title: string, data = {}): SaveEntry => ({ id: randomUUID(), kind: "expense", data: { householdId: home, title, amount: "45,50", category: "transport", expenseDate: today, source: "private", payerId: owner.id, ...data } });
  const pantry = (name: string, data = {}): SaveEntry => ({ id: randomUUID(), kind: "pantry", data: { householdId: home, name, quantity: 2, unit: "kg", expiresOn: null, ...data } });

  /** How many of everything with this name there are. */
  async function counts(name: string) {
    const [tasks, events, expenses, stock] = await Promise.all([
      listTasks(owner.id, home), listEventCalendarItems(owner.id, home, today, today), asUser(owner.id, (tx) => listMonthExpenses(tx, home, today.slice(0, 7))), listPantryItems(owner.id, home),
    ]);
    return [
      tasks.filter(({ title }) => title === name).length, events.filter((item) => item.kind === "event" && item.title === name).length,
      expenses.filter(({ title }) => title === name).length, stock.filter((item) => item.name === name).map(({ quantity }) => Number(quantity)),
    ];
  }

  it("saves every kind once, also when the same request comes again or twice at once", async () => {
    const name = `Wpis ${randomUUID().slice(0, 8)}`;
    const entries = [task(name), event(name), expense(name), pantry(name)];
    const saved = entries.map(({ id }) => ({ id, status: "saved" }));
    expect(await Promise.all([saveCaptureEntries(owner.id, entries), saveCaptureEntries(owner.id, entries)])).toEqual([saved, saved]);
    expect(await saveCaptureEntries(owner.id, entries)).toEqual(saved);
    expect(await counts(name)).toEqual([1, 1, 1, [2]]);
  });

  it("saves the others when one is refused, and says why at its field", async () => {
    const name = `Obok ${randomUUID().slice(0, 8)}`;
    const wrong = [expense(name, { source: "" }), expense(name, { source: "pool" }), task(" "), event(name, { endTime: "16:00" }), pantry(name, { quantity: 0 })];
    const results = await saveCaptureEntries(owner.id, [...wrong, task(name)]);
    expect(results.map((result) => [result.status, "field" in result ? result.field : undefined])).toEqual([
      ["refused", "source"], ["refused", "source"], ["refused", "text"], ["refused", "endTime"], ["refused", "quantity"], ["saved", undefined],
    ]);
    // A refused entry leaves no key: corrected, it is saved under the same id.
    expect(await saveCaptureEntries(owner.id, [{ ...wrong[1], data: { ...wrong[1].data, source: "private" } }])).toMatchObject([{ status: "saved" }]);
    expect(await counts(name)).toEqual([1, 0, 1, []]);
  });

  it("saves what one package holds, and refuses half of a size", async () => {
    const name = `Ryż ${randomUUID().slice(0, 8)}`;
    const size = { unit: "opak", packageQuantity: 500, packageUnit: "g" };
    expect(await saveCaptureEntries(owner.id, [pantry(name, size), pantry(name, { ...size, packageUnit: null }), pantry(name, { ...size, unit: "kg" })])).toMatchObject([
      { status: "saved" }, { status: "refused", field: "package" }, { status: "refused", field: "package" },
    ]);
    expect((await listPantryItems(owner.id, home)).filter((item) => item.name === name)).toMatchObject([{ quantity: 2, unit: "opak", packageQuantity: 500, packageUnit: "g" }]);
  });

  it("tells an entry corrected after it had been saved, also under another kind", async () => {
    const name = `Poprawka ${randomUUID().slice(0, 8)}`;
    const first = task(name);
    await saveCaptureEntries(owner.id, [first]);
    expect(await saveCaptureEntries(owner.id, [{ ...first, data: { ...first.data, title: `${name} inaczej` } }])).toMatchObject([{ status: "changed" }]);
    const [other] = await saveCaptureEntries(owner.id, [{ ...expense(name), id: first.id }]);
    expect(other).toMatchObject({ status: "changed", error: expect.stringContaining("zadanie") });
    expect(await counts(name)).toEqual([1, 0, 0, []]);
  });

  it("saves nothing in a household one does not belong to", async () => {
    const name = `Obcy ${randomUUID().slice(0, 8)}`;
    const results = await saveCaptureEntries(stranger.id, [
      task(name, { scope: "household", householdId: home, assignedUserId: "" }), event(name), expense(name, { payerId: stranger.id }), pantry(name),
    ], () => {});
    expect(results.every(({ status }) => status === "refused")).toBe(true);
    expect(await counts(name)).toEqual([0, 0, 0, []]);
  });

  it("keeps the keys to their owner", async () => {
    const entry = task(`Klucz ${randomUUID()}`);
    await saveCaptureEntries(owner.id, [entry]);
    const read = (userId: string) => asUser(userId, (tx) => tx.select().from(captureKeys).where(eq(captureKeys.entryId, entry.id)));
    expect(await read(owner.id)).toHaveLength(1);
    expect(await read(stranger.id)).toHaveLength(0);
    // Another person's entry of the same id is another entry.
    expect(await saveCaptureEntries(stranger.id, [entry])).toMatchObject([{ status: "saved" }]);
    await expect(asUser(stranger.id, (tx) => tx.insert(captureKeys).values({ userId: owner.id, entryId: randomUUID(), kind: "task", contentHash: "0".repeat(64) }))).rejects.toThrow();
    // A key younger than 90 days cannot be removed, nor changed.
    await asUser(owner.id, (tx) => tx.delete(captureKeys).where(eq(captureKeys.entryId, entry.id)));
    expect(await read(owner.id)).toHaveLength(1);
    await expect(asUser(owner.id, (tx) => tx.execute(sql`update public.capture_keys set kind = 'event'`))).rejects.toThrow();
  });
});
