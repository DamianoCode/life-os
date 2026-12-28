import { describe, expect, it, vi } from "vitest";
import { knownItems, overlayChanges, seenItem } from "../../src/app/_shopping/shopping-overlay";
import type { ShoppingRowData } from "../../src/app/_shopping/shopping-row";
import { noticeText, readAtLabel, syncLine, waitingLabel, waitingReason } from "../../src/app/_shopping/sync-text";
import { decideCheck, decideUndo, type ChangeTarget } from "../../src/modules/kitchen/changes/decide";
import { handleShoppingChangesPost, type ShoppingChangesDependencies } from "../../src/modules/kitchen/changes/http";
import { changesMaxBytes, changesPerRequest, type AddedRow, type ChangeResult, type ChangesRequest, type CheckChange, type SeenItem, type SentChange } from "../../src/modules/kitchen/changes/protocol";
import {
  clearAccountChanges, countAccountChanges, createChangeQueue, hasStoredChanges, safeStorage, type KeyValueStorage,
} from "../../src/modules/kitchen/changes/queue";
import { createShoppingSync, retryDelaysMs } from "../../src/modules/kitchen/changes/sender";

const v1 = "2026-12-28T10:00:00.000Z";
const v2 = "2026-12-28T10:05:00.000Z";
const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const milk = uuid(1);
const bread = uuid(2);
const seen = (patch: Partial<SeenItem> = {}): SeenItem =>
  ({ name: "mleko", checked: false, updatedAt: v1, expenseId: null, transferred: false, ...patch });

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

let ids = 100;
let clock = 1_000;
const queueFor = (storage: KeyValueStorage, userId = "ala", householdId = "dom") =>
  createChangeQueue({ storage, userId, householdId, newId: () => uuid(ids += 1), now: () => clock += 1 });

describe("shopping change queue", () => {
  it("keeps one entry per item with the last choice, in the order of choosing, across page loads", () => {
    const storage = memoryStorage();
    const queue = queueFor(storage);
    queue.check(milk, true, seen());
    queue.check(bread, true, seen({ name: "chleb" }));
    queue.check(milk, true, seen());
    expect(queueFor(storage).list()).toMatchObject([{ itemId: bread, checked: true }, { itemId: milk, checked: true }]);
  });

  it("drops a change taken back before it was sent, but sends the way back once a request went out", () => {
    const queue = queueFor(memoryStorage());
    queue.check(milk, true, seen());
    queue.check(milk, false, seen());
    expect(queue.list()).toEqual([]);

    queue.check(milk, true, seen());
    queue.markAttempted(queue.list());
    queue.check(milk, false, seen());
    // Not attempted itself, so the server may apply it whatever the version; back and forth it still has to be sent.
    expect(queue.list()).toMatchObject([{ checked: false, unsure: true }]);
    expect(queue.list()[0].attempted).toBeUndefined();
    queue.check(milk, true, seen());
    queue.check(milk, false, seen());
    expect(queue.list()).toMatchObject([{ checked: false, unsure: true }]);
  });

  it("an answer to a replaced choice does not remove the newer one, and moves what it is based on", () => {
    const queue = queueFor(memoryStorage());
    queue.check(milk, true, seen());
    const [first] = queue.list();
    queue.markAttempted([first]);
    queue.check(milk, false, seen());
    queue.settle(first, { checked: true, updatedAt: v2 });
    expect(queue.list()).toMatchObject([{ checked: false, seen: { checked: true, updatedAt: v2, expenseId: null } }]);
    expect(queue.list()[0].unsure).toBeUndefined();

    // The newer choice is what the server has now: nothing left to say.
    const [second] = queue.list();
    queue.markAttempted([second]);
    queue.check(milk, true, seen({ checked: true }));
    queue.settle(second, { checked: true, updatedAt: v2 });
    expect(queue.list()).toEqual([]);
  });

  it("keeps accounts and households apart, also when one id starts with another", () => {
    const storage = memoryStorage();
    queueFor(storage, "ala").check(milk, true, seen());
    queueFor(storage, "ala", "domek").check(bread, true, seen());
    queueFor(storage, "ala2").check(bread, true, seen());
    expect(queueFor(storage, "ala").list()).toHaveLength(1);
    expect(queueFor(storage, "al").list()).toEqual([]);
    expect(queueFor(storage, "ola").list()).toEqual([]);
    expect(countAccountChanges(storage, "ala")).toBe(2);
    clearAccountChanges(storage, "ala");
    expect(countAccountChanges(storage, "ala")).toBe(0);
    expect(queueFor(storage, "ala2").list()).toHaveLength(1);
    expect(hasStoredChanges(storage)).toBe(true);
  });

  it("ignores broken entries and works in memory when the storage is blocked or full", () => {
    const storage = memoryStorage();
    queueFor(storage).check(milk, true, seen());
    storage.setItem(storage.key(0)!, "{");
    expect(queueFor(storage).list()).toEqual([]);

    const full = { ...memoryStorage(), length: 0, setItem: () => { throw new Error("QuotaExceededError"); } };
    for (const blocked of [safeStorage(() => { throw new Error("SecurityError"); }), safeStorage(() => full)]) {
      const queue = queueFor(blocked);
      queue.check(milk, true, seen());
      expect(queue.list()).toHaveLength(1);
      queue.settle(queue.list()[0]);
      expect(queue.list()).toEqual([]);
    }
  });
});

const item = (checked: boolean, updatedAt = v2) => ({ checked, checkedAt: checked ? updatedAt : null, updatedAt, expenseId: null, transferred: false });
const addedAs = uuid(77);
const saved = (change: SentChange, updatedAt = v2): ChangeResult => change.kind === "check"
  ? { id: change.id, status: "saved", item: item(change.checked, updatedAt) }
  : change.removed ? { id: change.id, status: "saved" } : {
    id: change.id, status: "saved", item: item(false, updatedAt),
    row: { id: addedAs, name: change.name, quantity: change.quantity, unit: change.unit, aisle: "nabial" } satisfies AddedRow,
  };

/** A server and a phone with a hand-moved clock. `answers` are used up one per request; then everything is saved. */
function phone({ storage = memoryStorage(), userId = "ala" } = {}) {
  const requests: ChangesRequest[] = [];
  const answers: ((request: ChangesRequest) => Response | Promise<Response>)[] = [];
  const timers = new Map<number, { task: () => void; ms: number }>();
  let timer = 0;
  const connection = { online: true };
  const onSaved = vi.fn();
  const queue = queueFor(storage, userId);
  const sync = createShoppingSync({
    queue, userId, householdId: "dom", onSaved, now: () => clock,
    fetch: async (_path, init) => {
      const request = JSON.parse(String(init.body)) as ChangesRequest;
      requests.push(request);
      const answer = answers.shift();
      return answer ? answer(request) : Response.json({ ok: true, results: request.changes.map((change) => saved(change)) });
    },
    online: () => connection.online,
    exclusive: (task) => task(),
    setTimer: (task, ms) => {
      timers.set(timer += 1, { task, ms });
      return timer;
    },
    clearTimer: (id) => void timers.delete(id as number),
  });
  return { storage, queue, sync, requests, answers, timers, connection, onSaved };
}

const noAnswer = () => { throw new TypeError("Failed to fetch"); };
const status = (code: number, body: unknown = { ok: false, error: "x" }) => () => Response.json(body, { status: code });

describe("sending the queue", () => {
  it("saves a tick at once, confirms the row and says nothing about it", async () => {
    const { sync, requests, onSaved } = phone();
    await sync.check(milk, true, seen());
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ householdId: "dom", userId: "ala", changes: [{ kind: "check", itemId: milk, checked: true }] });
    expect(requests[0].changes[0]).not.toHaveProperty("resent");
    expect(sync.getState()).toMatchObject({ changes: [], trouble: null, recovered: 0 });
    expect(sync.getState().confirmed.get(milk)?.item.updatedAt).toBe(v2);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("waits without a connection with growing pauses, then sends all and reports it once", async () => {
    const { sync, answers, timers, requests } = phone();
    answers.push(...Array.from({ length: 8 }, () => noAnswer));
    await sync.check(milk, true, seen());
    expect(sync.getState()).toMatchObject({ trouble: "offline", changes: [{ itemId: milk }] });
    const pauses: number[] = [];
    for (let round = 0; round < 7; round += 1) {
      const [[id, { task, ms }], ...others] = timers;
      expect(others).toEqual([]);
      pauses.push(ms);
      timers.delete(id);
      task();
      await sync.flush();
      // `flush` joined the timer's run, so each round is one request.
      expect(requests).toHaveLength(round + 2);
    }
    expect(pauses).toEqual([...retryDelaysMs, retryDelaysMs.at(-1)]);
    await sync.flush();
    expect(sync.getState()).toMatchObject({ trouble: null, changes: [], recovered: 1 });
    expect(timers.size).toBe(0);
  });

  it("marks a change as sent again only when the first request may have left the device", async () => {
    const { sync, answers, requests, connection } = phone();
    connection.online = false;
    answers.push(noAnswer);
    await sync.check(milk, true, seen());
    connection.online = true;
    answers.push(noAnswer);
    await sync.flush();
    await sync.flush();
    expect(requests.map(({ changes }) => changes[0].resent)).toEqual([undefined, undefined, true]);
    expect(new Set(requests.map(({ changes }) => changes[0].id)).size).toBe(1);
  });

  it("remembers a request whose tab was closed before the answer", async () => {
    const { sync, answers, storage } = phone();
    answers.push(() => new Promise<Response>(() => {}));
    void sync.check(milk, true, seen());
    const reopened = phone({ storage });
    await reopened.sync.start();
    expect(reopened.requests[0].changes).toMatchObject([{ itemId: milk, resent: true }]);
    expect(reopened.sync.getState()).toMatchObject({ changes: [], recovered: 1 });
  });

  it("a server error is retried; an expired session or another account keeps the queue without a timer", async () => {
    for (const [answer, trouble, retried] of [
      [status(503), "server", true], [status(429), "server", true],
      [() => new Response("<html>Zaloguj się do Wi-Fi</html>"), "offline", true],
      [status(401), "signed_out", false],
      [status(409, { ok: false, error: "x", code: "other_account" }), "other_account", false],
      [status(400), "refused", false], [status(403), "refused", false], [status(404), "refused", false],
      [status(200, { ok: true, results: [] }), "refused", false],
    ] as const) {
      const { sync, answers, timers } = phone();
      answers.push(answer);
      await sync.check(milk, true, seen());
      expect(sync.getState(), trouble).toMatchObject({ trouble, changes: [{ itemId: milk }] });
      expect(timers.size, trouble).toBe(retried ? 1 : 0);
      await sync.flush();
      expect(sync.getState(), trouble).toMatchObject({ trouble: null, changes: [], recovered: 1 });
    }
  });

  it("after a refusal that saved nothing the next try is still the first one", async () => {
    const { sync, answers, requests } = phone();
    answers.push(status(401));
    await sync.check(milk, true, seen());
    await sync.flush();
    expect(requests[1].changes[0]).not.toHaveProperty("resent");
  });

  it("lost membership empties the queue and says which changes were not saved", async () => {
    const { sync, answers } = phone();
    answers.push(status(403, { ok: false, error: "x", code: "no_access" }));
    await sync.check(milk, true, seen());
    expect(sync.getState()).toMatchObject({ changes: [], notices: [{ name: "mleko", reason: "no_access" }] });
  });

  it("conflicts leave the queue and stay as messages until closed, also for the next visit", async () => {
    const { sync, answers, storage } = phone();
    answers.push(({ changes }) => Response.json({ ok: true, results: [{ id: changes[0].id, status: "conflict", reason: "renamed", name: "jogurt" }] }));
    await sync.check(milk, true, seen());
    expect(sync.getState()).toMatchObject({ changes: [], notices: [{ name: "mleko", reason: "renamed", now: "jogurt" }] });
    const next = phone({ storage });
    await next.sync.start();
    expect(next.sync.getState().notices).toHaveLength(1);
    next.sync.dismissNotices();
    expect(next.sync.getState().notices).toEqual([]);
    expect(storage.length).toBe(0);
  });

  it("a choice made while its predecessor is on the way is sent after it", async () => {
    const { sync, answers, requests } = phone();
    let release = () => {};
    answers.push((request) => new Promise((resolve) => {
      release = () => resolve(Response.json({ ok: true, results: request.changes.map((change) => saved(change)) }));
    }));
    const first = sync.check(milk, true, seen());
    await Promise.resolve();
    const second = sync.check(milk, false, seen());
    release();
    await Promise.all([first, second]);
    expect(requests).toMatchObject([{ changes: [{ checked: true }] }, { changes: [{ checked: false }] }]);
    expect(requests[1].changes[0]).toMatchObject({ seen: { checked: true, updatedAt: v2 } });
    expect(sync.getState().changes).toEqual([]);
  });

  it("splits a long queue into batches within the size limit", async () => {
    const { sync, answers, requests, connection } = phone();
    connection.online = false;
    const count = changesPerRequest + 5;
    answers.push(...Array.from({ length: count }, () => noAnswer));
    for (let index = 0; index < count; index += 1) await sync.check(uuid(1000 + index), true, seen({ name: "ż".repeat(120), expenseId: uuid(9) }));
    requests.length = 0;
    connection.online = true;
    await sync.flush();
    expect(requests.map(({ changes }) => changes.length)).toEqual([changesPerRequest, 5]);
    expect(new TextEncoder().encode(JSON.stringify(requests[0])).length).toBeLessThan(changesMaxBytes);
    expect(sync.getState().changes).toEqual([]);
  });

  it("never sends another account's queue", async () => {
    const { sync, answers, storage } = phone();
    answers.push(noAnswer);
    await sync.check(milk, true, seen());
    const other = phone({ storage, userId: "ola" });
    await other.sync.start();
    expect(other.requests).toEqual([]);
    expect(other.sync.getState().changes).toEqual([]);
    expect(countAccountChanges(storage, "ala")).toBe(1);
  });

  it("shows another tab's changes and reads the page again when that tab has sent them", async () => {
    const storage = memoryStorage();
    const first = phone({ storage });
    const second = phone({ storage });
    await second.sync.start();
    first.answers.push(noAnswer);
    await first.sync.check(milk, true, seen());
    second.sync.storageChanged(storage.key(0));
    expect(second.sync.getState().changes).toHaveLength(1);
    await first.sync.flush();
    second.sync.storageChanged(null);
    expect(second.sync.getState().changes).toEqual([]);
    expect(second.onSaved).toHaveBeenCalledTimes(1);
    second.sync.storageChanged("inny-klucz");
    expect(second.onSaved).toHaveBeenCalledTimes(1);
  });
});

const row = (patch: Partial<ShoppingRowData> = {}): ShoppingRowData => ({
  id: milk, name: "mleko", quantity: 1, unit: "l", bought: null, aisle: "nabial", checked: false, checkedAt: null, updatedAt: v1,
  recipeTitle: null, transferred: false, pantryLocation: "fridge", settled: false, expenseId: null, expense: null, ...patch,
} as ShoppingRowData);

describe("the list under waiting changes", () => {
  it("a refresh with old data does not take a waiting or a just confirmed tick back", async () => {
    const { sync, answers } = phone();
    answers.push(noAnswer);
    await sync.check(milk, true, seenItem(row()));
    const show = (items: ShoppingRowData[]) => overlayChanges(knownItems(items, sync.getState()), sync.getState())[0];
    expect(show([row()]).checked).toBe(true);
    await sync.flush();
    expect(show([row()])).toMatchObject({ checked: true, checkedAt: v2, updatedAt: v2 });
    // Someone un-ticked it since: the newer data wins.
    const newer = row({ updatedAt: "2026-12-28T10:06:00.000Z" });
    sync.dataArrived(new Map([[milk, newer.updatedAt]]));
    expect(sync.getState().confirmed.size).toBe(0);
    expect(show([newer]).checked).toBe(false);
  });

  it("a page read before the save, opened after the queue was emptied, still shows the saved tick", async () => {
    const { sync, storage } = phone();
    // The old page gets the answer while it is being replaced; the new one has the server's data from before the save.
    await sync.check(milk, true, seenItem(row()));
    const next = phone({ storage });
    await next.sync.start();
    next.sync.dataArrived(new Map([[milk, v1]]));
    const state = next.sync.getState();
    expect(state.changes).toEqual([]);
    expect(overlayChanges(knownItems([row()], state), state)[0]).toMatchObject({ checked: true, updatedAt: v2 });
    // And it asks for the current data instead of waiting for the next auto-refresh.
    expect(next.onSaved).toHaveBeenCalledTimes(1);
    next.sync.dataArrived(new Map([[milk, v2]]));
    expect(next.sync.getState().confirmed.size).toBe(0);
    expect(storage.length).toBe(0);
  });

  it("a list opened from the device shows the saved tick and stays: the server has just not answered", async () => {
    const { sync, storage } = phone();
    await sync.check(milk, true, seenItem(row()));
    const opened = phone({ storage });
    await opened.sync.start({ fromServer: false });
    const state = opened.sync.getState();
    expect(overlayChanges(knownItems([row()], state), state)[0]).toMatchObject({ checked: true, updatedAt: v2 });
    expect(opened.onSaved).not.toHaveBeenCalled();
    // What still waits is sent, and then the server's page is worth asking for.
    await opened.sync.check(milk, false, seenItem(row({ checked: true, updatedAt: v2 })));
    expect(opened.onSaved).toHaveBeenCalledTimes(1);
  });

  it("un-ticking clears the marks of the purchase, and another product shows as it is", () => {
    const bought = row({ checked: true, checkedAt: v1, transferred: true, settled: true, expenseId: uuid(9), bought: { quantity: 2, unit: null } });
    const change = { kind: "check" as const, id: uuid(3), itemId: milk, checked: false, seen: seenItem(bought), at: 5 };
    expect(overlayChanges([bought], { changes: [change] })[0])
      .toMatchObject({ checked: false, checkedAt: null, transferred: false, settled: false, expenseId: null, bought: null });
    const renamed = { ...bought, name: "jogurt" };
    expect(overlayChanges([renamed], { changes: [change] })[0]).toBe(renamed);
  });

  it("says it in Polish", () => {
    expect([1, 3, 5, 12, 22].map(waitingLabel)).toEqual(["1 zmiana czeka", "3 zmiany czekają", "5 zmian czeka", "12 zmian czeka", "22 zmiany czekają"]);
    expect(syncLine({ changes: [], trouble: null }, false, v1)).toBeNull();
    expect(readAtLabel(v1, new Date("2026-12-28T22:00:00.000Z"))).toBe("lista z 11:00");
    expect(readAtLabel(v1, new Date("2026-12-28T23:30:00.000Z"))).toBe("lista z 28 grudnia, 11:00");
    expect(syncLine({ changes: [], trouble: null }, true, v1)).toBe(`Bez połączenia · ${readAtLabel(v1)}`);
    expect(waitingReason({ changes: [], trouble: null })).toBeUndefined();
    expect(noticeText({ id: "1", name: "mleko", reason: "renamed", now: "jogurt" })).toContain("„mleko” to teraz „jogurt”");
  });
});

describe("items added without a connection", () => {
  const two = { name: "Mleko", quantity: 2, unit: "l" } as const;
  const show = (items: ShoppingRowData[], state: Parameters<typeof overlayChanges>[1] & Parameters<typeof knownItems>[1]) =>
    overlayChanges(knownItems(items, state), state);
  /** A phone without a connection; `sync.flush()` later finds one. */
  function offline() {
    const device = phone();
    device.connection.online = false;
    device.answers.push(...Array.from({ length: 8 }, () => noAnswer));
    return { ...device, reconnect: () => { device.connection.online = true; device.answers.length = 0; } };
  }

  it("shows a new item at once in its aisle, keeps a pasted list's order and sends it all once", async () => {
    const { sync, requests, reconnect } = offline();
    clock = 5_000;
    await sync.add([two, { name: "chleb", quantity: null, unit: null }]);
    const rows = show([], sync.getState());
    expect(rows).toMatchObject([
      { name: "Mleko", quantity: 2, unit: "l", aisle: "nabial", checked: false, waiting: { saved: null } }, { name: "chleb", aisle: "pieczywo" },
    ]);
    requests.length = 0;
    reconnect();
    await sync.flush();
    expect(requests).toHaveLength(1);
    expect(requests[0].changes).toMatchObject([{ kind: "add", ...two }, { kind: "add", name: "chleb" }]);
    expect(requests[0].changes[0].at).toBeLessThan(requests[0].changes[1].at!);
    expect(sync.getState().changes).toEqual([]);
  });

  it("is summed into the row the server will use, and a later tick belongs to both", async () => {
    const { sync } = offline();
    const milkRow = row({ quantity: 1, unit: "l" });
    await sync.add([two]);
    const [merged, ...others] = show([milkRow], sync.getState());
    expect(others).toEqual([]);
    expect(merged).toMatchObject({ id: milk, quantity: 3, waiting: { saved: milkRow, added: [{ quantity: 2 }] } });
    await sync.check(milk, true, seenItem(milkRow));
    expect(show([milkRow], sync.getState())).toMatchObject([{ id: milk, quantity: 3, checked: true }]);
  });

  it("written after the tick it is a new need with its own row", async () => {
    const { sync } = offline();
    await sync.check(milk, true, seenItem(row()));
    await sync.add([two]);
    expect(show([row()], sync.getState())).toMatchObject([{ id: milk, quantity: 1, checked: true }, { quantity: 2, checked: false }]);
  });

  it("can be ticked, un-ticked and removed before it is sent", async () => {
    const { sync, requests } = offline();
    await sync.add([two]);
    const [{ id }] = show([], sync.getState());
    const tick = (checked: boolean) => sync.check(id, checked, seenItem({ ...show([], sync.getState())[0], checked: false }));
    await tick(true);
    expect(show([], sync.getState())).toMatchObject([{ checked: true }]);
    expect(requests.at(-1)!.changes.map(({ kind }) => kind)).toEqual(["add", "check"]);
    await tick(false);
    expect(sync.getState().changes).toMatchObject([{ kind: "add" }]);
    await tick(true);
    await sync.removeAdded(id);
    expect(show([], sync.getState())).toEqual([]);
    // It never left the phone, so there is nothing to tell the server.
    expect(sync.getState().changes).toEqual([]);
  });

  it("removed after a request that may have saved it, it is sent as taken back", async () => {
    const { sync, answers, requests } = phone();
    answers.push(noAnswer, noAnswer);
    await sync.add([two]);
    await sync.removeAdded(sync.getState().changes[0].id);
    expect(show([], sync.getState())).toEqual([]);
    await sync.flush();
    expect(requests.at(-1)!.changes).toMatchObject([{ kind: "add", removed: true, resent: true }]);
    expect(sync.getState()).toMatchObject({ changes: [], notices: [] });
  });

  it("removed while its request is on the way, it is still taken back", async () => {
    const { sync, answers, requests } = phone();
    let release = () => {};
    answers.push((request) => new Promise((resolve) => { release = () => resolve(Response.json({ ok: true, results: request.changes.map((change) => saved(change)) })); }));
    const adding = sync.add([two]);
    await Promise.resolve();
    const removing = sync.removeAdded(sync.getState().changes[0].id);
    release();
    await Promise.all([adding, removing]);
    expect(requests.map(({ changes }) => changes[0])).toMatchObject([{ kind: "add" }, { kind: "add", removed: true }]);
    expect(show([], sync.getState())).toEqual([]);
    expect(sync.getState().changes).toEqual([]);
  });

  it("stays on the list between the answer and the page's next data, and not after its removal", async () => {
    const { sync } = phone();
    await sync.add([two]);
    expect(show([], sync.getState())).toMatchObject([{ id: addedAs, name: "Mleko", quantity: 2, aisle: "nabial", updatedAt: v2 }]);
    sync.dataArrived(new Map(), v1);
    expect(show([], sync.getState())).toHaveLength(1);
    // Read after the save and not there: someone removed it.
    sync.dataArrived(new Map(), "2026-12-28T10:06:00.000Z");
    expect(show([], sync.getState())).toEqual([]);
  });

  it("a tick made while the item is being sent goes on under the row it became", async () => {
    const { sync, answers, requests } = phone();
    let release = () => {};
    answers.push((request) => new Promise((resolve) => { release = () => resolve(Response.json({ ok: true, results: request.changes.map((change) => saved(change)) })); }));
    const adding = sync.add([two]);
    await Promise.resolve();
    const [added] = show([], sync.getState());
    const ticking = sync.check(added.id, true, seenItem(added));
    release();
    await Promise.all([adding, ticking]);
    expect(requests[1].changes).toMatchObject([{ kind: "check", itemId: addedAs, checked: true, seen: { updatedAt: v2 } }]);
    expect(show([], sync.getState())).toMatchObject([{ id: addedAs, name: "Mleko", checked: true }]);
  });

  it("a page from before additions leaves them alone and sends its ticks", () => {
    const storage = memoryStorage();
    // What step 1 stored: no `kind` other than `check`, no server keys.
    storage.setItem(`life-os:zakupy:1:ala:dom:check:${milk}`, JSON.stringify({ kind: "check", id: uuid(3), itemId: milk, checked: true, seen: seen(), at: 9, attempted: true }));
    const queue = queueFor(storage);
    queue.add([two]);
    expect(queue.list()).toMatchObject([{ kind: "check", itemId: milk, attempted: true }, { kind: "add" }]);
    expect([...Array(storage.length).keys()].map((index) => storage.key(index)!.split(":")[5])).toEqual(["check", "add"]);
  });
});

describe("decideCheck", () => {
  const target = (patch: Partial<ChangeTarget> = {}): ChangeTarget =>
    ({ name: "Mleko", checked: false, updatedAt: new Date(v1), expenseId: null, transferredAt: null, ...patch });
  const change = (patch: Partial<CheckChange> = {}): CheckChange =>
    ({ kind: "check", id: uuid(3), itemId: milk, checked: true, seen: seen(), ...patch });
  const untick = (patch: Partial<CheckChange> = {}) => change({ checked: false, seen: seen({ checked: true }), ...patch });

  it("applies, recognises the chosen state and refuses what the person did not see", () => {
    expect(decideCheck(change(), target())).toBe("apply");
    expect(decideCheck(change(), target({ checked: true, name: "jogurt" }))).toBe("already");
    expect(decideCheck(change(), undefined)).toBe("removed");
    expect(decideCheck(change(), target({ name: "jogurt" }))).toBe("renamed");
    // A new amount moves the version but not the product.
    expect(decideCheck(change(), target({ updatedAt: new Date(v2) }))).toBe("apply");
    expect(decideCheck(untick(), target({ checked: true, expenseId: uuid(9) }))).toBe("settled");
    expect(decideCheck(untick(), target({ checked: true, transferredAt: new Date(v2) }))).toBe("transferred");
    expect(decideCheck(untick({ seen: seen({ checked: true, expenseId: uuid(9), transferred: true }) }),
      target({ checked: true, expenseId: uuid(9), transferredAt: new Date(v1) }))).toBe("apply");
    expect(decideCheck(untick({ seen: seen({ checked: true, expenseId: uuid(8) }) }), target({ checked: true, expenseId: uuid(9) }))).toBe("settled");
  });

  it("takes an addition back only from a row nobody used since", () => {
    const row = { name: "Mleko", quantity: 2, expenseId: null, transferredAt: null };
    const added = { name: "mleko", quantity: 2 };
    expect(decideUndo(added, true, row)).toBe("delete");
    expect(decideUndo({ ...added, quantity: null }, true, { ...row, quantity: null })).toBe("delete");
    expect(decideUndo(added, false, { ...row, quantity: 3.1 })).toEqual({ quantity: 1.1 });
    // Someone's own 1 l was summed into the row it made.
    expect(decideUndo(added, true, { ...row, quantity: 3 })).toEqual({ quantity: 1 });
    // Summed into a row without an amount, or lowered since: what was there before is not known.
    for (const [change, inserted, now] of [
      [added, false, row], [added, true, { ...row, quantity: 1 }], [{ ...added, quantity: null }, false, row],
      [added, true, { ...row, name: "jogurt" }], [added, true, { ...row, expenseId: uuid(9) }], [added, true, { ...row, transferredAt: new Date(v1) }],
    ] as const) expect(decideUndo(change, inserted, now)).toBe("changed");
  });
});

describe("POST /zakupy/zmiany", () => {
  const body = (patch: Partial<ChangesRequest> = {}): ChangesRequest =>
    ({ householdId: "dom", userId: "ala", changes: [{ kind: "check", id: uuid(3), itemId: milk, checked: true, seen: seen() }], ...patch });
  function post(payload: unknown, dependencies: Partial<ShoppingChangesDependencies> = {}, headers: Record<string, string> = {}) {
    const text = typeof payload === "string" ? payload : JSON.stringify(payload);
    const deps: ShoppingChangesDependencies = { userId: async () => "ala", apply: vi.fn(async () => []), log: vi.fn(), ...dependencies };
    const request = new Request("http://localhost/zakupy/zmiany", {
      method: "POST", body: text,
      headers: { host: "localhost", origin: "http://localhost", "content-length": String(new TextEncoder().encode(text).length), ...headers },
    });
    return handleShoppingChangesPost(request, deps).then(async (response) => ({ status: response.status, body: await response.json(), deps, response }));
  }

  it("checks origin, session, size, body, account and membership before saving", async () => {
    const never = vi.fn(async () => []);
    expect((await post(body(), { apply: never }, { origin: "https://zly.example" })).status).toBe(403);
    expect((await post(body(), { apply: never, userId: async () => null })).status).toBe(401);
    expect((await post(body(), { apply: never }, { "content-length": String(changesMaxBytes + 1) })).status).toBe(413);
    expect((await post("{", { apply: never })).status).toBe(400);
    expect((await post(body({ changes: [] }), { apply: never })).status).toBe(400);
    expect((await post(body({ changes: Array.from({ length: changesPerRequest + 1 }, () => body().changes[0]) }), { apply: never })).status).toBe(400);
    expect(await post(body({ userId: "ola" }), { apply: never })).toMatchObject({ status: 409, body: { code: "other_account" } });
    expect(never).not.toHaveBeenCalled();
    expect(await post(body(), { apply: async () => null })).toMatchObject({ status: 403, body: { code: "no_access" } });
  });

  it("one change it does not understand does not hold up the rest", async () => {
    const { status: code, deps, response } = await post({ ...body(), changes: [{ kind: "add", id: uuid(4), text: "chleb" }, body().changes[0]] });
    expect(code).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(deps.apply).toHaveBeenCalledWith("ala", "dom", [{ id: uuid(4), change: null }, { id: uuid(3), change: body().changes[0] }]);
  });

  it("a failed save is a JSON 500, and the log has no item names", async () => {
    const log = vi.fn();
    const { status: code } = await post(body(), { log, apply: async () => { throw new Error("mleko"); } });
    expect(code).toBe(500);
    expect(log.mock.calls.flat().join()).not.toContain("mleko");
  });
});
