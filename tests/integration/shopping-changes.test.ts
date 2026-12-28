import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { householdDay } from "../../src/modules/budget/plan";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import type { SentChange } from "../../src/modules/kitchen/changes/protocol";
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
  const change = (item: Awaited<ReturnType<typeof add>>, checked: boolean, patch: Partial<SentChange> = {}): SentChange => ({
    kind: "check", id: randomUUID(), itemId: item.id, checked,
    seen: {
      name: item.name, checked: item.checked, updatedAt: item.updatedAt.toISOString(), expenseId: item.expenseId,
      transferred: item.transferredAt !== null,
    },
    ...patch,
  });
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
    expect(await send([{ ...tick, resent: true }])).toMatchObject([{ status: "conflict", reason: "changed" }]);
    expect((await find(item.id))!.checked).toBe(false);

    const bought = await add("chleb C", true);
    const untick = change(bought, false);
    await send([untick]);
    await setShoppingItemChecked(owner.id, bought.id, true);
    expect(await send([{ ...untick, resent: true }])).toMatchObject([{ status: "conflict", reason: "changed" }]);
    expect((await find(bought.id))!.checked).toBe(true);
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
