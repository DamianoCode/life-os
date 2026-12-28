import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { shoppingListChanges } from "../../src/db/kitchen-schema";
import { auth, authDb } from "../../src/lib/auth";
import { householdDay } from "../../src/modules/budget/plan";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import type { AddChange, CheckChange, SentChange } from "../../src/modules/kitchen/changes/protocol";
import { applyShoppingChanges } from "../../src/modules/kitchen/changes/service";
import {
  addShoppingItems, deleteShoppingItem, listShoppingItems, setShoppingItemChecked, updateShoppingItem,
} from "../../src/modules/kitchen/shopping";
import { settleShoppingExpense } from "../../src/modules/kitchen/shopping-settlement";
import { transferShoppingToPantry } from "../../src/modules/pantry/transfer";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom zmian", slug: randomUUID() } });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

describe("changes sent from a phone's queue", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Olek testowy"), account("Gość testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
  }, 20_000);
  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  const find = async (id: string) => (await listShoppingItems(owner.id, home)).find((entry) => entry.id === id);
  async function add(name: string, checked = false) {
    await addShoppingItems(owner.id, home, [{ name, quantity: null, unit: null }]);
    const { id } = (await listShoppingItems(owner.id, home)).find((entry) => entry.name === name)!;
    if (checked) await setShoppingItemChecked(owner.id, id, true);
    return (await find(id))!;
  }
  /** A choice made while looking at `item`. */
  const change = (item: Awaited<ReturnType<typeof add>>, checked: boolean): SentChange & CheckChange => ({
    kind: "check", id: randomUUID(), itemId: item.id, checked,
    seen: {
      name: item.name, checked: item.checked, updatedAt: item.updatedAt.toISOString(), expenseId: item.expenseId,
      transferred: item.transferredAt !== null,
    },
  });
  /** "mleko 2 l" written without a connection. */
  const addition = (name: string, quantity: number | null = null, patch: Partial<AddChange & SentChange> = {}): SentChange & AddChange =>
    ({ kind: "add", id: randomUUID(), name, quantity, unit: null, ...patch });
  const named = async (name: string) => (await listShoppingItems(owner.id, home)).filter((entry) => entry.name === name);
  const keyOf = (id: string, userId = owner.id) => asUser(userId, (tx) => tx.select().from(shoppingListChanges).where(eq(shoppingListChanges.changeId, id)));
  const send = (changes: SentChange[], userId = member.id, householdId = home) =>
    applyShoppingChanges(userId, householdId, changes.map((entry) => ({ id: entry.id, change: entry })));
  const settle = (item: Awaited<ReturnType<typeof add>>) => settleShoppingExpense(owner.id, {
    householdId: home, requestKey: randomUUID(), title: "Sklep testowy", category: "food", amountMinor: 1000n,
    expenseDate: householdDay(), source: "private", payerId: owner.id,
  }, [{ id: item.id, checkedAt: item.checkedAt!.toISOString() }]);

  it("applies a batch and answers each change with the row", async () => {
    const [milk, bread] = [await add("mleko A"), await add("chleb A", true)];
    const changes = [change(milk, true), change(bread, false)];
    const invalid = randomUUID();
    const results = await applyShoppingChanges(member.id, home, [
      { id: changes[0].id, change: changes[0] }, { id: invalid, change: null }, { id: changes[1].id, change: changes[1] },
    ]);
    const [milkNow, breadNow] = [(await find(milk.id))!, (await find(bread.id))!];
    expect(results).toEqual([
      { id: changes[0].id, status: "saved", item: { checked: true, checkedAt: milkNow.checkedAt!.toISOString(), updatedAt: milkNow.updatedAt.toISOString(), expenseId: null, transferred: false } },
      { id: invalid, status: "invalid" },
      { id: changes[1].id, status: "saved", item: { checked: false, checkedAt: null, updatedAt: breadNow.updatedAt.toISOString(), expenseId: null, transferred: false } },
    ]);
    expect([milkNow.checked, breadNow.checked]).toEqual([true, false]);
  });

  it("the same batch again changes nothing, not even the tick time", async () => {
    const item = await add("mleko B");
    const batch = [change(item, true)];
    await send(batch);
    const after = await find(item.id);
    expect(await send(batch)).toMatchObject([{ status: "saved", item: { checked: true } }]);
    expect(await send([{ ...batch[0], resent: true }])).toMatchObject([{ status: "saved" }]);
    expect(await find(item.id)).toEqual(after);
  });

  it("a batch sent again does not undo what someone did after the first one", async () => {
    const item = await add("mleko C");
    const tick = change(item, true);
    await send([tick]);
    await setShoppingItemChecked(owner.id, item.id, false);
    // Saved before: only the answer again, with the row as it is now.
    expect(await send([{ ...tick, resent: true }])).toMatchObject([{ status: "saved", item: { checked: false } }]);
    expect((await find(item.id))!.checked).toBe(false);

    const bought = await add("chleb C", true);
    const untick = change(bought, false);
    await send([untick]);
    await setShoppingItemChecked(owner.id, bought.id, true);
    expect(await send([{ ...untick, resent: true }])).toMatchObject([{ status: "saved", item: { checked: true } }]);
    expect((await find(bought.id))!.checked).toBe(true);
  });

  it("a tick whose first request never arrived is applied although someone changed the amount meanwhile", async () => {
    const item = await add("mleko C2");
    await updateShoppingItem(owner.id, item.id, { name: item.name, quantity: 3, unit: null, aisle: "nabial" });
    expect(await send([{ ...change(item, true), resent: true }])).toMatchObject([{ status: "saved", item: { checked: true } }]);
  });

  it("an addition is summed once, however many times and at once it is sent", async () => {
    await addShoppingItems(owner.id, home, [{ name: "Mąka J", quantity: 1, unit: null }]);
    const [flour, eggs] = [addition("maka j", 2), addition("jajka J", 10)];
    const first = await send([flour, eggs]);
    const [row] = await named("Mąka J");
    expect(row.quantity).toBe(3);
    expect(first).toMatchObject([
      { id: flour.id, status: "saved", item: { checked: false }, row: { id: row.id, name: "Mąka J", quantity: 3 } },
      { id: eggs.id, status: "saved", row: { name: "jajka J", quantity: 10, aisle: "nabial" } },
    ]);
    const again = [flour, eggs].map((entry) => ({ ...entry, resent: true }));
    const answers = await Promise.all([send(again), send(again), send(again), send(again)]);
    for (const answer of answers) expect(answer).toMatchObject([{ status: "saved", row: { id: row.id, quantity: 3 } }, { status: "saved", row: { quantity: 10 } }]);
    // The first request ever, twice at the same time.
    const bread = addition("chleb J", 1);
    await Promise.all([send([bread]), send([bread]), send([{ ...bread, resent: true }])]);
    expect(await named("Mąka J")).toMatchObject([{ quantity: 3 }]);
    expect(await named("jajka J")).toMatchObject([{ quantity: 10 }]);
    expect(await named("chleb J")).toMatchObject([{ quantity: 1, addedByUserId: member.id }]);
  });

  it("an item added, ticked and added again keeps that order, also in a later request", async () => {
    const [first, second] = [addition("mleko K", 2), addition("mleko K", 1)];
    const tick = (id: string, checked = true): SentChange => ({
      kind: "check", id: randomUUID(), itemId: id, checked,
      seen: { name: "mleko K", checked: !checked, updatedAt: new Date().toISOString(), expenseId: null, transferred: false },
    });
    const ticked = tick(first.id);
    const results = await send([first, ticked, second]);
    const rows = await named("mleko K");
    expect(rows.map(({ quantity, checked }) => ({ quantity, checked }))).toEqual([{ quantity: 1, checked: false }, { quantity: 2, checked: true }]);
    expect(results).toMatchObject([{ status: "saved" }, { status: "saved", itemId: rows[1].id, item: { checked: true } }, { status: "saved", row: { id: rows[0].id } }]);
    // Nothing moves when the whole batch comes again, and the phone's name for the row still works.
    await send([first, ticked, second].map((entry) => ({ ...entry, resent: true })));
    expect(await named("mleko K")).toEqual(rows);
    expect(await send([tick(first.id, false)])).toMatchObject([{ status: "saved", itemId: rows[1].id, item: { checked: false } }]);
  });

  it("an addition taken back is undone, and never comes back with a late first request", async () => {
    const back = (entry: AddChange & SentChange) => ({ ...entry, removed: true as const, resent: true });
    await addShoppingItems(owner.id, home, [{ name: "mleko L", quantity: 1, unit: null }]);
    const [summed, own, never, used] = [addition("mleko L", 2), addition("chleb L", 1), addition("masło L"), addition("ser L")];
    await send([summed, own, used]);
    const [cheese] = await named("ser L");
    await updateShoppingItem(owner.id, cheese.id, { name: "twaróg L", quantity: null, unit: null, aisle: "nabial" });
    expect(await send([back(summed), back(own), back(never), back(used)])).toMatchObject([
      { status: "saved" }, { status: "saved" }, { status: "saved" }, { status: "conflict", reason: "changed" },
    ]);
    const after = await listShoppingItems(owner.id, home);
    await send([summed, own, never, back(summed), back(own)]);
    expect(await listShoppingItems(owner.id, home)).toEqual(after);
    expect(await named("mleko L")).toMatchObject([{ quantity: 1 }]);
    expect([await named("chleb L"), await named("masło L"), await named("twaróg L")]).toMatchObject([[], [], [{}]]);
  });

  it("a sum above the limit is refused on its own, without a key", async () => {
    await addShoppingItems(owner.id, home, [{ name: "woda M", quantity: 9_999_999, unit: null }]);
    const [tooMuch, fine] = [addition("woda M", 5), addition("sok M", 1)];
    expect(await send([tooMuch, fine])).toMatchObject([{ status: "conflict", reason: "quantity" }, { status: "saved" }]);
    expect(await named("woda M")).toMatchObject([{ quantity: 9_999_999 }]);
    expect(await keyOf(tooMuch.id)).toEqual([]);
  });

  it("keys belong to their household: strangers neither read, use nor block them", async () => {
    const ours = addition("mleko N", 2);
    await send([ours]);
    const [row] = await named("mleko N");
    await expect(send([ours], stranger.id)).rejects.toBeInstanceOf(KitchenAccessError);
    // The same key in their own household is just their own addition, and our row cannot be named through it.
    const theirs = await send([ours, { ...change(row, true), itemId: ours.id }], stranger.id, otherHome);
    expect(theirs).toMatchObject([{ status: "saved" }, { status: "saved" }]);
    expect((await find(row.id))!.checked).toBe(false);
    expect((await keyOf(ours.id)).map(({ householdId }) => householdId)).toEqual([home]);
    expect((await keyOf(ours.id, stranger.id)).map(({ householdId }) => householdId)).toEqual([otherHome]);

    const insert = (userId: string, author: string) => asUser(userId, (tx) =>
      tx.insert(shoppingListChanges).values({ householdId: home, changeId: randomUUID(), userId: author, itemId: null }));
    await expect(insert(stranger.id, stranger.id)).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(insert(member.id, owner.id)).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(asUser(member.id, (tx) => tx.update(shoppingListChanges).set({ createdAt: new Date(0) }))).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("cleaning up removes only keys older than their time, and what is sent again later is refused, not repeated", async () => {
    const day = 24 * 60 * 60 * 1000;
    const [old, young] = [randomUUID(), randomUUID()];
    await asUser(member.id, (tx) => tx.insert(shoppingListChanges).values([[old, 91], [young, 89]].map(([changeId, days]) => ({
      householdId: home, changeId: String(changeId), userId: member.id, itemId: null, createdAt: new Date(Date.now() - Number(days) * day),
    }))));
    // Not even a direct delete reaches a younger key.
    await asUser(member.id, (tx) => tx.delete(shoppingListChanges).where(sql`${shoppingListChanges.changeId} = ${young}`));
    const stale = addition("mleko O", 2, { resent: true, at: Date.now() - 91 * day });
    const waited = addition("chleb O", 2, { at: Date.now() - 91 * day });
    expect(await send([stale, waited])).toMatchObject([{ status: "conflict", reason: "expired" }, { status: "saved" }]);
    expect(await keyOf(old)).toEqual([]);
    expect(await keyOf(young)).toHaveLength(1);
    expect([await named("mleko O"), await named("chleb O")]).toMatchObject([[], [{ quantity: 2 }]]);
  });

  it("someone else's identical tick is a success that keeps their tick time", async () => {
    const item = await add("mleko D");
    await setShoppingItemChecked(owner.id, item.id, true);
    const after = await find(item.id);
    expect(await send([change(item, true)])).toMatchObject([{ status: "saved", item: { checkedAt: after!.checkedAt!.toISOString() } }]);
    expect(await find(item.id)).toEqual(after);
  });

  it("a removed item and another product are refused; a new amount or spelling is not", async () => {
    const [removed, renamed, edited] = [await add("mleko E"), await add("chleb E"), await add("masło E")];
    await deleteShoppingItem(owner.id, removed.id);
    await updateShoppingItem(owner.id, renamed.id, { name: "jogurt E", quantity: null, unit: null, aisle: "nabial" });
    await updateShoppingItem(owner.id, edited.id, { name: "Maslo e", quantity: 2, unit: null, aisle: "nabial" });
    expect(await send([change(removed, true), change(renamed, true), change(edited, true)])).toMatchObject([
      { status: "conflict", reason: "removed" }, { status: "conflict", reason: "renamed", name: "jogurt E" }, { status: "saved" },
    ]);
    expect((await find(renamed.id))!.checked).toBe(false);
    expect((await find(edited.id))!.checked).toBe(true);
  });

  it("un-ticking is refused when the item was settled or moved to the pantry meanwhile, and allowed when that was seen", async () => {
    const [settled, moved] = [await add("mleko F", true), await add("chleb F", true)];
    expect(await settle(settled)).toMatchObject({ status: "saved" });
    await transferShoppingToPantry(owner.id, home, {
      requestKey: randomUUID(), items: [{ shoppingItemId: moved.id, quantity: 1, unit: null, expiresOn: null }],
    });
    expect(await send([change(settled, false), change(moved, false)])).toMatchObject([
      { status: "conflict", reason: "settled", item: { checked: true } }, { status: "conflict", reason: "transferred", item: { transferred: true } },
    ]);
    const now = (await find(settled.id))!;
    expect(now).toMatchObject({ checked: true, settled: true });
    expect((await find(moved.id))!.transferredAt).not.toBeNull();

    expect(await send([change(now, false), change((await find(moved.id))!, false)])).toMatchObject([{ status: "saved" }, { status: "saved" }]);
    expect(await find(settled.id)).toMatchObject({ checked: false, expenseId: null });
    expect(await find(moved.id)).toMatchObject({ checked: false, transferredAt: null });
  });

  it("decides after a settlement that was already waiting for the list", async () => {
    const item = await add("mleko G", true);
    const client = await appPool.connect();
    try {
      await client.query("begin");
      const { rows: [{ pid }] } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
      await client.query("select pg_advisory_xact_lock(hashtextextended('kitchen-shopping:' || $1, 0))", [home]);
      const blocked = async (count: number) => {
        for (let attempt = 0; attempt < 200; attempt += 1) {
          const { rows: [{ n }] } = await client.query<{ n: number }>(
            "select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted and $1 = any(pg_blocking_pids(pid))", [pid]);
          if (n >= count) return;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        throw new Error("Nobody waits for the list");
      };
      const settling = settle(item);
      await blocked(1);
      const sending = send([change(item, false)]);
      await blocked(2);
      await client.query("commit");
      expect(await settling).toMatchObject({ status: "saved" });
      expect(await sending).toMatchObject([{ status: "conflict", reason: "settled" }]);
    } finally {
      await client.query("rollback").catch(() => {});
      client.release();
    }
    expect(await find(item.id)).toMatchObject({ checked: true, settled: true });
  });

  it("another household's item looks removed, and its list is closed to strangers and former members", async () => {
    const item = await add("mleko H");
    const tick = change(item, true);
    await expect(send([tick], stranger.id)).rejects.toBeInstanceOf(KitchenAccessError);
    // Their own household, our item: nothing about it is told.
    expect(await send([tick], stranger.id, otherHome)).toEqual([{ id: tick.id, status: "conflict", reason: "removed" }]);

    const former = await account("Była domowniczka");
    const added = await auth.api.addMember({ body: { organizationId: home, userId: former.id, role: "member" } });
    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home, memberIdOrEmail: added!.id } });
    await expect(send([tick], former.id)).rejects.toBeInstanceOf(KitchenAccessError);
    expect((await find(item.id))!.checked).toBe(false);
  });
});
