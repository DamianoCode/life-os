import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { householdDay } from "../../src/modules/budget/plan";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import {
  addShoppingItems, clearCheckedItems, deleteShoppingItem, listShoppingItems, setShoppingItemChecked,
} from "../../src/modules/kitchen/shopping";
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

  /** Adds the items and ticks them; returns their ids by name. */
  async function bought(userId: string, householdId: string, names: string[]) {
    await addShoppingItems(userId, householdId, names.map((name) => ({ name, quantity: null, unit: null })));
    const items = await listShoppingItems(userId, householdId);
    const ids = new Map<string, string>();
    for (const name of names) {
      const item = items.find((entry) => entry.name === name && !entry.checked)!;
      await setShoppingItemChecked(userId, item.id, true);
      ids.set(name, item.id);
    }
    return ids;
  }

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
    const byName = (name: string) => items.find((item) => item.name === name)!;
    expect(byName("Mleko A")).toMatchObject({ checked: true, expenseTitle: "Biedronka A", expenseAmountMinor: 4520n });
    expect(byName("Chleb A").expenseId).toBe(byName("Mleko A").expenseId);
    expect(byName("Jajka A")).toMatchObject({ checked: true, expenseId: null, expenseTitle: null });
    expect(await expenseCount(home, "Biedronka A")).toBe(1);

    // A retry with the same key: no second expense and the same links, whatever the retry selected.
    await expect(settleShoppingExpense(owner.id, command, [ids.get("Jajka A")!]))
      .resolves.toEqual({ status: "saved", settledCount: 2, replayed: true });
    expect(await expenseCount(home, "Biedronka A")).toBe(1);
    expect((await listShoppingItems(owner.id, home)).find((item) => item.name === "Jajka A")?.expenseId).toBeNull();
    // The same key with other data is the budget's usual conflict.
    await expect(settleShoppingExpense(owner.id, { ...command, amountMinor: 999n }, [ids.get("Jajka A")!]))
      .resolves.toEqual({ status: "expense", result: "conflict" });

    // The rest gets its own expense.
    await expect(settleShoppingExpense(member.id, expense(member.id, { title: "Piekarnia A" }), [ids.get("Jajka A")!]))
      .resolves.toMatchObject({ status: "saved", settledCount: 1 });
  });

  it("saves nothing when a chosen item was deleted, un-ticked or settled in the meantime", async () => {
    const ids = await bought(owner.id, home, ["Mleko B", "Chleb B", "Ser B"]);
    await deleteShoppingItem(member.id, ids.get("Mleko B")!);
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep B" }), [...ids.values()]))
      .resolves.toEqual({ status: "items_changed", removed: 1, unchecked: [], settled: [] });

    await setShoppingItemChecked(member.id, ids.get("Chleb B")!, false);
    await settleShoppingExpense(member.id, expense(member.id, { title: "Inny B" }), [ids.get("Ser B")!]);
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep B" }), [ids.get("Chleb B")!, ids.get("Ser B")!]))
      .resolves.toEqual({ status: "items_changed", removed: 0, unchecked: ["Chleb B"], settled: ["Ser B"] });
    expect(await expenseCount(home, "Sklep B")).toBe(0);
  });

  it("leaves the items as they were when the budget refuses the expense", async () => {
    const ids = await bought(owner.id, home, ["Mleko C"]);
    await expect(settleShoppingExpense(owner.id, { ...expense(owner.id, { title: "Z puli C" }), source: "pool", payerId: undefined } as never,
      [ids.get("Mleko C")!])).resolves.toEqual({ status: "expense", result: "insufficient_pool_balance" });
    expect((await listShoppingItems(owner.id, home)).find((item) => item.name === "Mleko C")?.expenseId).toBeNull();
    expect(await expenseCount(home, "Z puli C")).toBe(0);
  });

  it("un-ticking clears the link and keeps the expense; clearing removes settled items too", async () => {
    const ids = await bought(owner.id, home, ["Mleko D", "Chleb D"]);
    await settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep D" }), [...ids.values()]);
    await setShoppingItemChecked(member.id, ids.get("Mleko D")!, false);
    await setShoppingItemChecked(member.id, ids.get("Mleko D")!, true);
    const items = await listShoppingItems(owner.id, home);
    expect(items.find((item) => item.name === "Mleko D")).toMatchObject({ checked: true, expenseId: null });
    expect(items.find((item) => item.name === "Chleb D")?.expenseTitle).toBe("Sklep D");
    expect(await expenseCount(home, "Sklep D")).toBe(1);

    await clearCheckedItems(owner.id, home);
    expect((await listShoppingItems(owner.id, home)).filter((item) => item.checked)).toEqual([]);
    expect(await expenseCount(home, "Sklep D")).toBe(1);
  });

  it("lets one of two concurrent saves of the same items through", async () => {
    // The same request twice at once (a double submit): one expense, the second sees the first.
    const twice = await bought(owner.id, home, ["Mleko F"]);
    const command = expense(owner.id, { title: "Podwójny F" });
    const outcomes = await Promise.all([1, 2].map(() => settleShoppingExpense(owner.id, command, [twice.get("Mleko F")!])));
    expect(outcomes.map((outcome) => outcome.status === "saved" && outcome.replayed).sort()).toEqual([false, true]);
    expect(await expenseCount(home, "Podwójny F")).toBe(1);

    // Two members with their own keys for the same item: one expense, the other is told the item has one.
    const shared = await bought(owner.id, home, ["Chleb F"]);
    const [first, second] = await Promise.all([
      settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep F" }), [shared.get("Chleb F")!]),
      settleShoppingExpense(member.id, expense(member.id, { title: "Sklep F" }), [shared.get("Chleb F")!]),
    ]);
    expect([first.status, second.status].sort()).toEqual(["items_changed", "saved"]);
    expect([first, second].find((outcome) => outcome.status === "items_changed")).toMatchObject({ settled: ["Chleb F"] });
    expect(await expenseCount(home, "Sklep F")).toBe(1);
  });

  it("never settles another household's items or links one to another household's expense", async () => {
    const foreign = await bought(stranger.id, otherHome, ["Cudze mleko"]);
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { title: "Sklep E" }), [foreign.get("Cudze mleko")!]))
      .resolves.toEqual({ status: "items_changed", removed: 1, unchecked: [], settled: [] });
    await expect(settleShoppingExpense(owner.id, expense(owner.id, { householdId: otherHome }), [foreign.get("Cudze mleko")!]))
      .rejects.toBeInstanceOf(KitchenAccessError);

    // Directly as the application role: the composite key keeps a link inside the household.
    const ids = await bought(owner.id, home, ["Mleko E"]);
    const command = expense(owner.id, { title: "Sklep E" });
    await settleShoppingExpense(owner.id, command, [ids.get("Mleko E")!]);
    const [{ expenseId }] = (await listShoppingItems(owner.id, home)).filter((item) => item.name === "Mleko E");
    await expect(asApp(stranger.id, "update shopping_list_items set expense_id = $1 where household_id = $2 returning id", [expenseId, otherHome]))
      .rejects.toMatchObject({ code: "23503" });
    // Only bought items carry an expense.
    await expect(asApp(owner.id, "update shopping_list_items set checked = false, checked_at = null where id = $1", [ids.get("Mleko E")]))
      .rejects.toMatchObject({ code: "23514" });
    // The lookup only finds the caller's own purchases.
    const lookup = "select public.household_purchase_expense_id($1, $2) as id";
    await expect(asApp(owner.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: expenseId }] });
    await expect(asApp(member.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: null }] });
    await expect(asApp(stranger.id, lookup, [home, command.requestKey])).resolves.toMatchObject({ rows: [{ id: null }] });
  });
});
