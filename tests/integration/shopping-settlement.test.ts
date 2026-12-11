import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { householdDay } from "../../src/modules/budget/plan";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import {
  addShoppingItems, clearCheckedItems, deleteShoppingItem, listShoppingItems, setShoppingItemChecked, updateShoppingItem,
} from "../../src/modules/kitchen/shopping";
import type { SettlementChoice, ToBuyChoice } from "../../src/modules/kitchen/settlement";
import { settleShoppingExpense } from "../../src/modules/kitchen/shopping-settlement";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { email, id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Zakupy testowe", slug: randomUUID() } });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

async function asApp(userId: string, query: string, params: unknown[]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query(query, params);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

/**
 * Runs `operation` while another transaction holds a lock (`lock`), waits until `waiters` sessions are blocked by it
 * (so the operations really wait, not merely run one after another), applies `change` in the holding transaction and
 * commits. Returns what the waiting operations returned.
 */
async function whileLocked<T>(userId: string, lock: string, params: unknown[], operations: (() => Promise<T>)[], change?: [string, unknown[]]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    await client.query(lock, params);
    const { rows: [{ pid }] } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
    const results: Promise<T>[] = [];
    for (const operation of operations) {
      results.push(operation());
      // One at a time, so they queue for the lock in this order.
      await waitForBlocked(pid, results.length);
    }
    if (change) await client.query(...change);
    await client.query("commit");
    return await Promise.all(results);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function waitForBlocked(holder: number, count: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows: [{ n }] } = await appPool.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))", [holder]);
    if (n >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Expected ${count} operation(s) waiting for the lock`);
}

const listLock = "select pg_advisory_xact_lock(hashtextextended('kitchen-shopping:' || $1, 0))";
const rowLock = "select id from shopping_list_items where id = $1 for update";

describe("settling bought shopping items with an expense", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;

  const expense = (userId: string, fields: Partial<{ title: string; amountMinor: bigint; requestKey: string; householdId: string }> = {}) => ({
    householdId: home, requestKey: randomUUID(), title: "Sklep testowy", category: "food" as const,
    amountMinor: 4520n, expenseDate: householdDay(), source: "private" as const, payerId: userId, ...fields,
  });

  /** Adds the items and ticks them; returns them by name as the sheet sends them (id and tick time). */
  async function bought(userId: string, householdId: string, names: string[]) {
    await addShoppingItems(userId, householdId, names.map((name) => ({ name, quantity: null, unit: null })));
    const added = await listShoppingItems(userId, householdId);
    for (const name of names) await setShoppingItemChecked(userId, added.find((entry) => entry.name === name && !entry.checked)!.id, true);
    const items = await listShoppingItems(userId, householdId);
    return new Map<string, SettlementChoice>(names.map((name) => {
      const item = items.find((entry) => entry.name === name && entry.checked)!;
      return [name, { id: item.id, checkedAt: item.checkedAt!.toISOString() }];
    }));
  }

  const item = async (name: string) => (await listShoppingItems(owner.id, home)).find((entry) => entry.name === name)!;
  const expenseCount = async (householdId: string, title: string) =>
    (await asApp(owner.id, "select count(*)::int as n from expenses where household_id = $1 and title = $2", [householdId, title])).rows[0].n;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Olek testowy"), account("Gość testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("records the expense and links only the chosen items, which then show it", async () => {
    const ids = await bought(owner.id, home, ["Mleko A", "Chleb A", "Jajka A"]);
    const command = expense(owner.id, { title: "Biedronka A" });
    await expect(settleShoppingExpense(owner.id, command, [ids.get("Mleko A")!, ids.get("Chleb A")!]))
      .resolves.toEqual({ status: "saved", settledCount: 2, replayed: false });

    const items = await listShoppingItems(member.id, home);
    const byName = (name: string) => items.find((entry) => entry.name === name)!;
    expect(byName("Mleko A")).toMatchObject({ checked: true, settled: true, expense: { title: "Biedronka A", amountMinor: 4520n, cancelled: false } });
    expect(byName("Chleb A").expenseId).toBe(byName("Mleko A").expenseId);
    expect(byName("Jajka A")).toMatchObject({ checked: true, settled: false, expenseId: null, expense: null });
    expect(await expenseCount(home, "Biedronka A")).toBe(1);

    // A retry with the same key: no second expense and the same links, whatever the retry selected.
    await expect(settleShoppingExpense(owner.id, command, [ids.get("Jajka A")!]))
      .resolves.toEqual({ status: "saved", settledCount: 2, replayed: true });
    expect(await expenseCount(home, "Biedronka A")).toBe(1);
    expect((await item("Jajka A")).expenseId).toBeNull();
    // The same key with other data is the budget's usual conflict.
    await expect(settleShoppingExpense(owner.id, { ...command, amountMinor: 999n }, [ids.get("Jajka A")!]))
      .resolves.toEqual({ status: "expense", result: "conflict" });

    // The rest gets its own expense.
    await expect(settleShoppingExpense(member.id, expense(member.id, { title: "Piekarnia A" }), [ids.get("Jajka A")!]))
      .resolves.toMatchObject({ status: "saved", settledCount: 1 });
  });

  it("saves nothing when a chosen item was deleted, un-ticked, bought again or settled in the meantime", async () => {
    const ids = await bought(owner.id, home, ["Mleko B", "Chleb B", "Ser B", "Kawa B"]);
    await deleteShoppingItem(member.id, ids.get("Mleko B")!.id);
    await setShoppingItemChecked(member.id, ids.get("Chleb B")!.id, false);
    await settleShoppingExpense(member.id, expense(member.id, { title: "Inny B" }), [ids.get("Ser B")!]);
    // Un-ticked and ticked again: a new purchase of the same row, not the one the sheet showed.
    await setShoppingItemChecked(member.id, ids.get("Kawa B")!.id, false);
    await setShoppingItemChecked(member.id, ids.get("Kawa B")!.id, true);
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep B" }), [...ids.values()]))
      .resolves.toEqual({ status: "items_changed", removed: 1, unchecked: ["Chleb B"], rebought: ["Kawa B"], settled: ["Ser B"], ticked: [], changed: [] });
    expect(await expenseCount(home, "Sklep B")).toBe(0);

    // With the current tick time the new purchase settles.
    const kawa = await item("Kawa B");
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep B" }), [{ id: kawa.id, checkedAt: kawa.checkedAt!.toISOString() }]))
      .resolves.toMatchObject({ status: "saved", settledCount: 1 });
  });

  it("leaves the items as they were when the budget refuses the expense", async () => {
    const ids = await bought(owner.id, home, ["Mleko C"]);
    await expect(settleShoppingExpense(owner.id, { ...expense(owner.id, { title: "Z puli C" }), source: "pool", payerId: undefined } as never,
      [ids.get("Mleko C")!])).resolves.toEqual({ status: "expense", result: "insufficient_pool_balance" });
    expect((await item("Mleko C")).expenseId).toBeNull();
    expect(await expenseCount(home, "Z puli C")).toBe(0);
  });

  it("a cancelled expense settles nothing: its items go back to settling, a refund changes nothing", async () => {
    const ids = await bought(owner.id, home, ["Mleko G", "Chleb G"]);
    await settleShoppingExpense(owner.id, expense(owner.id, { title: "Pomyłka G" }), [ids.get("Mleko G")!]);
    await settleShoppingExpense(owner.id, expense(owner.id, { title: "Zwrot G" }), [ids.get("Chleb G")!]);
    const [wrong, refunded] = [(await item("Mleko G")).expenseId!, (await item("Chleb G")).expenseId!];

    await expect(recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: refunded, requestKey: randomUUID(), kind: "refund", amountMinor: 4520n, date: householdDay(),
    })).resolves.toBe("saved");
    await expect(recordExpenseAdjustment(member.id, {
      householdId: home, expenseId: wrong, requestKey: randomUUID(), kind: "cancellation", reason: "Zła kwota",
    })).resolves.toBe("saved");

    // A full refund keeps the item settled, with the purchase amount.
    expect(await item("Chleb G")).toMatchObject({ settled: true, expense: { title: "Zwrot G", amountMinor: 4520n, cancelled: false } });
    expect(await item("Mleko G")).toMatchObject({ settled: false, expenseId: wrong, expense: { title: "Pomyłka G", cancelled: true } });

    // The corrected expense takes the link over.
    await expect(settleShoppingExpense(member.id, expense(member.id, { title: "Poprawny G" }), [ids.get("Mleko G")!]))
      .resolves.toMatchObject({ status: "saved", settledCount: 1 });
    expect(await item("Mleko G")).toMatchObject({ settled: true, expense: { title: "Poprawny G", cancelled: false } });
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Znowu G" }), [ids.get("Chleb G")!]))
      .resolves.toMatchObject({ status: "items_changed", settled: ["Chleb G"] });
  });

  it("un-ticking clears the link and keeps the expense; clearing removes settled items too", async () => {
    const ids = await bought(owner.id, home, ["Mleko D", "Chleb D"]);
    await settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep D" }), [...ids.values()]);
    await setShoppingItemChecked(member.id, ids.get("Mleko D")!.id, false);
    await setShoppingItemChecked(member.id, ids.get("Mleko D")!.id, true);
    expect(await item("Mleko D")).toMatchObject({ checked: true, expenseId: null, settled: false });
    expect((await item("Chleb D")).expense?.title).toBe("Sklep D");
    expect(await expenseCount(home, "Sklep D")).toBe(1);

    await clearCheckedItems(owner.id, home);
    expect((await listShoppingItems(owner.id, home)).filter((entry) => entry.checked)).toEqual([]);
    expect(await expenseCount(home, "Sklep D")).toBe(1);
  });

  it("clears only the bought items the confirmation showed, settled or not as shown", async () => {
    const otherList = await household(owner);
    const ids = await bought(owner.id, otherList, ["Mleko H", "Chleb H"]);
    const mleko = { id: ids.get("Mleko H")!.id, settled: false };
    // Someone ticked "Chleb H" after the confirmation showed only "Mleko H": nothing goes.
    await expect(clearCheckedItems(owner.id, otherList, [mleko])).resolves.toBe("stale");
    await expect(clearCheckedItems(owner.id, otherList, [mleko, { id: ids.get("Chleb H")!.id, settled: true }])).resolves.toBe("stale");
    expect((await listShoppingItems(owner.id, otherList)).filter((entry) => entry.checked)).toHaveLength(2);
    await expect(clearCheckedItems(owner.id, otherList, [mleko, { id: ids.get("Chleb H")!.id, settled: false }])).resolves.toBe(2);
  });

  describe("waits for the lock another operation holds", () => {
    it("un-ticking, deleting or ticking again while a save waits: the save sees it and saves nothing", async () => {
      const ids = await bought(owner.id, home, ["Mleko I", "Chleb I", "Ser I"]);
      const settle = (name: string) => () => settleShoppingExpense(owner.id, expense(owner.id, { title: "Czeka I" }), [ids.get(name)!]);

      await expect(whileLocked(member.id, rowLock, [ids.get("Mleko I")!.id], [settle("Mleko I")],
        ["update shopping_list_items set checked = false, checked_at = null, expense_id = null where id = $1", [ids.get("Mleko I")!.id]]))
        .resolves.toEqual([{ status: "items_changed", removed: 0, unchecked: ["Mleko I"], rebought: [], settled: [], ticked: [], changed: [] }]);
      await expect(whileLocked(member.id, rowLock, [ids.get("Chleb I")!.id], [settle("Chleb I")],
        ["delete from shopping_list_items where id = $1", [ids.get("Chleb I")!.id]]))
        .resolves.toEqual([{ status: "items_changed", removed: 1, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] }]);
      await expect(whileLocked(member.id, rowLock, [ids.get("Ser I")!.id], [settle("Ser I")],
        ["update shopping_list_items set checked_at = clock_timestamp() where id = $1", [ids.get("Ser I")!.id]]))
        .resolves.toEqual([{ status: "items_changed", removed: 0, unchecked: [], rebought: ["Ser I"], settled: [], ticked: [], changed: [] }]);
      expect(await expenseCount(home, "Czeka I")).toBe(0);
    });

    it("clearing before a waiting save: the save finds the item gone", async () => {
      const list = await household(owner);
      const ids = await bought(owner.id, list, ["Mleko J"]);
      const [cleared, settled] = await whileLocked<unknown>(owner.id, listLock, [list], [
        () => clearCheckedItems(owner.id, list, [{ id: ids.get("Mleko J")!.id, settled: false }]),
        () => settleShoppingExpense(owner.id, expense(owner.id, { householdId: list, title: "Po czyszczeniu J" }), [ids.get("Mleko J")!]),
      ]);
      expect(cleared).toBe(1);
      expect(settled).toEqual({ status: "items_changed", removed: 1, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] });
      expect(await expenseCount(list, "Po czyszczeniu J")).toBe(0);
    });

    it("a save before a waiting clear: the clear sees the item settled and removes nothing", async () => {
      const list = await household(owner);
      const ids = await bought(owner.id, list, ["Mleko K"]);
      const [settled, cleared] = await whileLocked<unknown>(owner.id, listLock, [list], [
        () => settleShoppingExpense(owner.id, expense(owner.id, { householdId: list, title: "Przed czyszczeniem K" }), [ids.get("Mleko K")!]),
        () => clearCheckedItems(owner.id, list, [{ id: ids.get("Mleko K")!.id, settled: false }]),
      ]);
      expect(settled).toMatchObject({ status: "saved", settledCount: 1 });
      expect(cleared).toBe("stale");
      expect((await listShoppingItems(owner.id, list)).filter((entry) => entry.settled)).toHaveLength(1);
    });

    it("two saves of different items both wait for the list lock", async () => {
      const list = await household(owner);
      const ids = await bought(owner.id, list, ["Mleko L", "Chleb L"]);
      const outcomes = await whileLocked(owner.id, listLock, [list], ["Mleko L", "Chleb L"].map((name) =>
        () => settleShoppingExpense(owner.id, expense(owner.id, { householdId: list, title: `Lista ${name}` }), [ids.get(name)!])));
      expect(outcomes).toMatchObject([{ status: "saved" }, { status: "saved" }]);
    });

    it("the same command twice at once: one expense, the second is the retry", async () => {
      const ids = await bought(owner.id, home, ["Mleko F"]);
      const command = expense(owner.id, { title: "Podwójny F" });
      const outcomes = await whileLocked(owner.id, listLock, [home], [1, 2].map(() =>
        () => settleShoppingExpense(owner.id, command, [ids.get("Mleko F")!])));
      expect(outcomes).toEqual([{ status: "saved", settledCount: 1, replayed: false }, { status: "saved", settledCount: 1, replayed: true }]);
      expect(await expenseCount(home, "Podwójny F")).toBe(1);
    });
  });

  describe("from a receipt (Z paragonu)", () => {
    /** Adds the items to buy and returns them by name as the sheet sends them (id and time of the last change). */
    async function toBuy(householdId: string, names: string[]) {
      await addShoppingItems(owner.id, householdId, names.map((name) => ({ name, quantity: null, unit: null })));
      const items = await listShoppingItems(owner.id, householdId);
      return new Map<string, ToBuyChoice>(names.map((name) => {
        const entry = items.find((candidate) => candidate.name === name && !candidate.checked)!;
        return [name, { id: entry.id, updatedAt: entry.updatedAt.toISOString() }];
      }));
    }
    /** A list of its own, shared with `member` like `home`. */
    async function sharedList() {
      const list = await household(owner);
      await auth.api.addMember({ body: { organizationId: list, userId: member.id, role: "member" } });
      return list;
    }
    const byName = async (householdId: string, name: string) => (await listShoppingItems(owner.id, householdId)).filter((entry) => entry.name === name);

    it("ticks off, settles and adds in one expense; a retry changes nothing", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko R", "Chleb R", "Masło R"]);
      const ticked = await bought(owner.id, list, ["Jajka R", "Kawa R"]);
      const command = expense(owner.id, { householdId: list, title: "Sklep z paragonu R" });
      const receipt = {
        toBuy: [wanted.get("Mleko R")!, wanted.get("Chleb R")!],
        added: [{ name: "Baton czekoladowy R", quantity: 2, unit: "szt" as const }, { name: "Jabłka R", quantity: null, unit: null }],
      };
      await expect(settleShoppingExpense(owner.id, command, [ticked.get("Jajka R")!], receipt))
        .resolves.toEqual({ status: "saved", settledCount: 5, replayed: false });

      const items = await listShoppingItems(member.id, list);
      const find = (name: string) => items.find((entry) => entry.name === name)!;
      const expenseId = find("Jajka R").expenseId;
      expect(expenseId).not.toBeNull();
      for (const name of ["Mleko R", "Chleb R", "Baton czekoladowy R", "Jabłka R"]) {
        expect(find(name)).toMatchObject({ checked: true, expenseId, settled: true, expense: { title: "Sklep z paragonu R" } });
      }
      expect(find("Baton czekoladowy R")).toMatchObject({ quantity: 2, unit: "szt", addedByUserId: owner.id, transferredAt: null });
      // The aisle is guessed from the name, as for any new item.
      expect(find("Jabłka R").aisle).toBe("warzywa-owoce");
      // Not chosen: still to buy, and the other bought item still waits for its expense.
      expect(find("Masło R")).toMatchObject({ checked: false, expenseId: null });
      expect(find("Kawa R")).toMatchObject({ checked: true, expenseId: null, settled: false });

      // The same command again, also with another choice: no second expense, no line added twice.
      await expect(settleShoppingExpense(owner.id, command, [ticked.get("Kawa R")!], { toBuy: [wanted.get("Masło R")!], added: receipt.added }))
        .resolves.toEqual({ status: "saved", settledCount: 5, replayed: true });
      expect(await byName(list, "Baton czekoladowy R")).toHaveLength(1);
      expect((await byName(list, "Masło R"))[0].checked).toBe(false);
      expect(await expenseCount(list, "Sklep z paragonu R")).toBe(1);
    });

    it("saves nothing when an item to buy was deleted, ticked off or edited in the meantime", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko S", "Chleb S", "Ser S", "Sok S"]);
      await deleteShoppingItem(member.id, wanted.get("Mleko S")!.id);
      await setShoppingItemChecked(member.id, wanted.get("Chleb S")!.id, true);
      // Someone edited "Ser S" (an amount): the version changed.
      await updateShoppingItem(member.id, wanted.get("Ser S")!.id, { name: "Ser S", quantity: 1, unit: "szt", aisle: "nabial" });
      const command = expense(owner.id, { householdId: list, title: "Sklep S" });
      await expect(settleShoppingExpense(owner.id, command, [], {
        toBuy: [...wanted.values()], added: [{ name: "Nowość S", quantity: null, unit: null }],
      })).resolves.toEqual({ status: "items_changed", removed: 1, unchecked: [], rebought: [], settled: [], ticked: ["Chleb S"], changed: ["Ser S"] });
      expect(await expenseCount(list, "Sklep S")).toBe(0);
      expect(await byName(list, "Nowość S")).toHaveLength(0);
      expect((await byName(list, "Sok S"))[0]).toMatchObject({ checked: false, expenseId: null });

      // With the list as it is now the save goes through.
      const sok = (await byName(list, "Sok S"))[0];
      await expect(settleShoppingExpense(owner.id, command, [], { toBuy: [{ id: sok.id, updatedAt: sok.updatedAt.toISOString() }], added: [] }))
        .resolves.toMatchObject({ status: "saved", settledCount: 1 });
    });

    it("leaves the list as it was when the budget refuses the expense", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko T"]);
      await expect(settleShoppingExpense(owner.id, { ...expense(owner.id, { householdId: list, title: "Z puli T" }), source: "pool", payerId: undefined } as never,
        [], { toBuy: [wanted.get("Mleko T")!], added: [{ name: "Nowość T", quantity: null, unit: null }] }))
        .resolves.toEqual({ status: "expense", result: "insufficient_pool_balance" });
      expect((await byName(list, "Mleko T"))[0]).toMatchObject({ checked: false, expenseId: null });
      expect(await byName(list, "Nowość T")).toHaveLength(0);
    });

    it("refuses an added name the list would refuse, before writing anything", async () => {
      const list = await sharedList();
      const command = expense(owner.id, { householdId: list, title: "Zła nazwa U" });
      await expect(settleShoppingExpense(owner.id, command, [], { toBuy: [], added: [{ name: "x".repeat(121), quantity: null, unit: null }] }))
        .rejects.toThrow();
      await expect(settleShoppingExpense(owner.id, command, [], { toBuy: [], added: [] })).rejects.toBeInstanceOf(RangeError);
      expect(await expenseCount(list, "Zła nazwa U")).toBe(0);
    });

    it("remembers what the receipt says was bought next to the list's amount; un-ticking clears it", async () => {
      const list = await sharedList();
      await addShoppingItems(owner.id, list, [{ name: "Mleko Q", quantity: 1, unit: "l" }, { name: "Chleb Q", quantity: null, unit: null }]);
      const wanted = new Map((await listShoppingItems(owner.id, list)).map((entry) => [entry.name, { id: entry.id, updatedAt: entry.updatedAt.toISOString() }]));
      const ticked = await bought(owner.id, list, ["Ser Q"]);
      const command = expense(owner.id, { householdId: list, title: "Sklep Q" });
      const receipt = {
        toBuy: [wanted.get("Mleko Q")!, wanted.get("Chleb Q")!],
        added: [{ name: "Baton Q", quantity: 2, unit: "szt" as const }, { name: "Gałka Q", quantity: 1, unit: "szczypta" as const }],
        bought: [
          { id: wanted.get("Mleko Q")!.id, name: "Mleko Q", quantity: 2, unit: "szt" as const },
          { id: ticked.get("Ser Q")!.id, name: "Ser Q", quantity: 0.535, unit: "kg" as const },
        ],
      };
      await expect(settleShoppingExpense(owner.id, command, [ticked.get("Ser Q")!], receipt))
        .resolves.toEqual({ status: "saved", settledCount: 5, replayed: false });

      const items = await listShoppingItems(member.id, list);
      const find = (name: string) => items.find((entry) => entry.name === name)!;
      // The list's own amount stays as written: "na liście 1 l · z paragonu 2 szt.".
      expect(find("Mleko Q")).toMatchObject({ checked: true, quantity: 1, unit: "l", boughtQuantity: 2, boughtUnit: "szt" });
      expect(find("Ser Q")).toMatchObject({ quantity: null, boughtQuantity: 0.535, boughtUnit: "kg" });
      // Matched without an amount on the receipt: nothing remembered.
      expect(find("Chleb Q")).toMatchObject({ checked: true, boughtQuantity: null, boughtUnit: null });
      // A line added from the receipt: its amount is also what was bought. A unit no receipt gives is not.
      expect(find("Baton Q")).toMatchObject({ quantity: 2, unit: "szt", boughtQuantity: 2, boughtUnit: "szt" });
      expect(find("Gałka Q")).toMatchObject({ quantity: 1, unit: "szczypta", boughtQuantity: null, boughtUnit: null });

      // A retry with other amounts changes nothing.
      await expect(settleShoppingExpense(owner.id, command, [ticked.get("Ser Q")!], {
        ...receipt, bought: [{ id: wanted.get("Mleko Q")!.id, name: "Mleko Q", quantity: 5, unit: "l" as const }],
      })).resolves.toMatchObject({ status: "saved", replayed: true });
      expect((await byName(list, "Mleko Q"))[0]).toMatchObject({ boughtQuantity: 2, boughtUnit: "szt" });

      // Un-ticking: to buy again, so the amount of that purchase goes with its expense; ticked again it has none.
      await setShoppingItemChecked(member.id, find("Mleko Q").id, false);
      expect((await byName(list, "Mleko Q"))[0]).toMatchObject({ checked: false, expenseId: null, boughtQuantity: null, boughtUnit: null });
      await setShoppingItemChecked(member.id, find("Mleko Q").id, true);
      expect((await byName(list, "Mleko Q"))[0]).toMatchObject({ checked: true, quantity: 1, boughtQuantity: null });
    });

    it("renamed to another product before the save: the receipt's amount is refused and nothing is saved", async () => {
      const list = await sharedList();
      const ticked = await bought(owner.id, list, ["Mleko X", "Chleb X"]);
      const milk = ticked.get("Mleko X")!;
      // Someone renames the bought milk after the read: its tick time stays the same.
      await updateShoppingItem(member.id, milk.id, { name: "Jogurt X", quantity: null, unit: null, aisle: "nabial" });
      const command = expense(owner.id, { householdId: list, title: "Sklep X" });
      const bought_ = [{ id: milk.id, name: "Mleko X", quantity: 2, unit: "szt" as const }];
      await expect(settleShoppingExpense(owner.id, command, [milk, ticked.get("Chleb X")!], { toBuy: [], added: [], bought: bought_ }))
        .resolves.toEqual({ status: "items_changed", removed: 0, unchecked: [], rebought: [], settled: [], ticked: [], changed: ["Jogurt X"] });
      expect(await expenseCount(list, "Sklep X")).toBe(0);
      expect((await byName(list, "Jogurt X"))[0]).toMatchObject({ expenseId: null, boughtQuantity: null });

      // Confirmed by hand in the sheet, which now shows the new name: the save goes through.
      await expect(settleShoppingExpense(owner.id, command, [milk], { toBuy: [], added: [], bought: [{ ...bought_[0], name: "Jogurt X" }] }))
        .resolves.toMatchObject({ status: "saved", settledCount: 1 });
      expect((await byName(list, "Jogurt X"))[0]).toMatchObject({ boughtQuantity: 2, boughtUnit: "szt" });
    });

    it("renamed to another product after the save: the receipt's amount goes; a new aisle, amount or spelling keeps it", async () => {
      const list = await sharedList();
      const ticked = await bought(owner.id, list, ["Mleko Y", "Ser Y"]);
      const command = expense(owner.id, { householdId: list, title: "Sklep Y" });
      await settleShoppingExpense(owner.id, command, [...ticked.values()], { toBuy: [], added: [], bought: [
        { id: ticked.get("Mleko Y")!.id, name: "Mleko Y", quantity: 2, unit: "szt" },
        { id: ticked.get("Ser Y")!.id, name: "Ser Y", quantity: 0.535, unit: "kg" },
      ] });
      const cheese = ticked.get("Ser Y")!.id;
      await updateShoppingItem(member.id, cheese, { name: "ser  y", quantity: 1, unit: "kg", aisle: "inne" });
      expect((await byName(list, "ser  y"))[0]).toMatchObject({ quantity: 1, aisle: "inne", boughtQuantity: 0.535, boughtUnit: "kg" });
      await updateShoppingItem(member.id, ticked.get("Mleko Y")!.id, { name: "Jogurt Y", quantity: null, unit: null, aisle: "nabial" });
      expect((await byName(list, "Jogurt Y"))[0]).toMatchObject({ checked: true, boughtQuantity: null, boughtUnit: null });
    });

    it("refuses a receipt amount out of the list's limits, a unit no receipt gives or one for an item not chosen", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko V", "Chleb V"]);
      const milk = wanted.get("Mleko V")!;
      const command = expense(owner.id, { householdId: list, title: "Zła ilość V" });
      const save = (bought: { id: string; quantity: number; unit: string | null; name?: string }[]) =>
        settleShoppingExpense(owner.id, command, [], { toBuy: [milk], added: [], bought: bought.map((entry) => ({ name: "Mleko V", ...entry })) } as never);
      for (const bought of [
        [{ id: milk.id, quantity: 0, unit: "szt" }],
        [{ id: milk.id, quantity: -2, unit: "szt" }],
        [{ id: milk.id, quantity: 0.5355, unit: "kg" }],
        [{ id: milk.id, quantity: 10_000_000, unit: "g" }],
        [{ id: milk.id, quantity: Number.NaN, unit: "szt" }],
        [{ id: milk.id, quantity: 1, unit: "lyzka" }],
        [{ id: milk.id, quantity: 1, unit: "beczka" }],
        [{ id: wanted.get("Chleb V")!.id, quantity: 1, unit: "szt" }],
        [{ id: milk.id, quantity: 1, unit: "szt" }, { id: milk.id, quantity: 2, unit: "szt" }],
        [{ id: milk.id, quantity: 1, unit: "szt", name: "" }],
      ]) await expect(save(bought)).rejects.toThrow();
      expect(await expenseCount(list, "Zła ilość V")).toBe(0);
      expect((await byName(list, "Mleko V"))[0]).toMatchObject({ checked: false, boughtQuantity: null });
    });

    it("the database keeps a bought amount only on a bought item, within limits and never a unit alone", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko W"]);
      const id = wanted.get("Mleko W")!.id;
      const update = (set: string, params: unknown[] = []) => asApp(owner.id, `update shopping_list_items set ${set} where id = $1`, [id, ...params]);
      await expect(update("bought_quantity = 2")).rejects.toThrow(/shopping_item_bought_checked/);
      await expect(update("checked = true, checked_at = now(), bought_unit = 'szt'")).rejects.toThrow(/shopping_item_bought_unit_quantity/);
      await expect(update("checked = true, checked_at = now(), bought_quantity = 'NaN'")).rejects.toThrow(/shopping_item_bought_quantity_positive/);
      await expect(update("checked = true, checked_at = now(), bought_quantity = 1, bought_unit = 'beczka'")).rejects.toThrow(/shopping_item_bought_unit/);
      // The application role may write both columns of a bought item.
      await expect(update("checked = true, checked_at = now(), bought_quantity = $2, bought_unit = 'kg'", ["0.535"])).resolves.toMatchObject({ rowCount: 1 });
    });

    it("an item to buy someone ticks off, edits or deletes while the save waits: the save sees it and saves nothing", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko V", "Chleb V", "Ser V"]);
      const settle = (name: string) => () => settleShoppingExpense(owner.id, expense(owner.id, { householdId: list, title: "Czeka V" }), [], {
        toBuy: [wanted.get(name)!], added: [{ name: `Dopisane ${name}`, quantity: null, unit: null }],
      });
      const none = { removed: 0, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] };

      await expect(whileLocked(member.id, rowLock, [wanted.get("Mleko V")!.id], [settle("Mleko V")],
        ["update shopping_list_items set checked = true, checked_at = now(), updated_at = now() where id = $1", [wanted.get("Mleko V")!.id]]))
        .resolves.toEqual([{ status: "items_changed", ...none, ticked: ["Mleko V"] }]);
      await expect(whileLocked(member.id, rowLock, [wanted.get("Chleb V")!.id], [settle("Chleb V")],
        ["update shopping_list_items set name = 'Chleb V', updated_at = clock_timestamp() where id = $1", [wanted.get("Chleb V")!.id]]))
        .resolves.toEqual([{ status: "items_changed", ...none, changed: ["Chleb V"] }]);
      await expect(whileLocked(member.id, listLock, [list], [settle("Ser V")],
        ["delete from shopping_list_items where id = $1", [wanted.get("Ser V")!.id]]))
        .resolves.toEqual([{ status: "items_changed", ...none, removed: 1 }]);
      expect(await expenseCount(list, "Czeka V")).toBe(0);
      expect((await listShoppingItems(owner.id, list)).filter(({ name }) => name.startsWith("Dopisane"))).toEqual([]);
    });

    it("two people with the same item to buy: one save ticks it off, the other is told", async () => {
      const list = await sharedList();
      const wanted = await toBuy(list, ["Mleko W"]);
      const outcomes = await whileLocked(owner.id, listLock, [list], [owner, member].map((person) =>
        () => settleShoppingExpense(person.id, expense(person.id, { householdId: list, title: `Paragon ${person.id}` }), [], {
          toBuy: [wanted.get("Mleko W")!], added: [],
        })));
      expect(outcomes).toMatchObject([{ status: "saved", settledCount: 1 }, { status: "items_changed", ticked: ["Mleko W"] }]);
    });
  });

  it("never settles another household's items or links one to another household's expense", async () => {
    const foreign = await bought(stranger.id, otherHome, ["Cudze mleko"]);
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep E" }), [foreign.get("Cudze mleko")!]))
      .resolves.toEqual({ status: "items_changed", removed: 1, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] });
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { householdId: otherHome }), [foreign.get("Cudze mleko")!]))
      .rejects.toBeInstanceOf(KitchenAccessError);

    // Directly as the application role: the composite key keeps a link inside the household.
    const ids = await bought(owner.id, home, ["Mleko E"]);
    const command = expense(owner.id, { title: "Sklep E" });
    await settleShoppingExpense(owner.id, command, [ids.get("Mleko E")!]);
    const { expenseId } = await item("Mleko E");
    await expect(asApp(stranger.id, "update shopping_list_items set expense_id = $1 where household_id = $2 returning id", [expenseId, otherHome]))
      .rejects.toMatchObject({ code: "23503" });
    // Only bought items carry an expense.
    await expect(asApp(owner.id, "update shopping_list_items set checked = false, checked_at = null where id = $1", [ids.get("Mleko E")!.id]))
      .rejects.toMatchObject({ code: "23514" });
    // The lookups only answer members, and the purchase lookup only the caller's own purchases.
    const lookup = "select public.household_purchase_expense_id($1, $2) as id";
    await expect(asApp(owner.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: expenseId }] });
    await expect(asApp(member.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: null }] });
    await expect(asApp(stranger.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: null }] });
    const labels = "select count(*)::int as n from public.read_household_expense_labels($1, $2::uuid[])";
    await expect(asApp(member.id, labels, [home, [expenseId]])).resolves.toMatchObject({ rows: [{ n: 1 }] });
    await expect(asApp(stranger.id, labels, [home, [expenseId]])).resolves.toMatchObject({ rows: [{ n: 0 }] });
  });
});
