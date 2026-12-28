import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { addDays } from "../../src/lib/iso-day";
import { auth, authDb } from "../../src/lib/auth";
import { buildAccountExport } from "../../src/modules/account/export";
import { recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { householdDay } from "../../src/modules/budget/plan";
import { KitchenAccessError } from "../../src/modules/kitchen/access";
import type { PriceLine } from "../../src/modules/kitchen/prices/input";
import {
  correctShop, deletePrice, joinProducts, listProductPrices, readListPrices, readProduct, renameProduct, splitName,
} from "../../src/modules/kitchen/prices/service";
import { addShoppingItems, listShoppingItems } from "../../src/modules/kitchen/shopping";
import { settleShoppingExpense } from "../../src/modules/kitchen/shopping-settlement";

const today = householdDay();

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { name, email, id: result.response.user.id, headers: new Headers({ cookie }) };
}
type Account = Awaited<ReturnType<typeof account>>;

async function household(owner: Account) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Ceny testowe", slug: randomUUID() } });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

async function asApp(userId: string, query: string, params: unknown[] = []) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query(query, params);
  } finally {
    await client.query("rollback").catch(() => {});
    client.release();
  }
}

const price = (position: number, name: string, amount: string, fields: Partial<PriceLine> = {}): PriceLine =>
  ({ position, receiptName: name.toUpperCase(), name, quantity: 1, unit: "szt", amount, chosen: false, ...fields });

describe("prices from receipts", () => {
  let owner: Account;
  let member: Account;
  let stranger: Account;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Olek testowy"), account("Gość testowy")]);
  }, 20_000);
  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  async function home() {
    const id = await household(owner);
    await auth.api.addMember({ body: { organizationId: id, userId: member.id, role: "member" } });
    return id;
  }
  /** Saves a receipt with one line added to the list, as the "Z paragonu" sheet does. */
  function buy(householdId: string, title: string, day: string, lines: PriceLine[], { requestKey = randomUUID(), seller = null as string | null } = {}) {
    return settleShoppingExpense(owner.id, {
      householdId, requestKey, title, category: "food", amountMinor: 5000n, expenseDate: day, source: "private", payerId: owner.id,
    }, [], { toBuy: [], added: [{ name: "dopisane", quantity: null, unit: null }], prices: { seller, lines } });
  }
  const summary = async (householdId: string, name: string) => (await listProductPrices(member.id, householdId, today)).find((product) => product.name === name);

  it("saves the lines with the expense once, and nothing when the expense is refused", async () => {
    const id = await home();
    const requestKey = randomUUID();
    const lines = [price(0, "Mleko 1L", "349"), price(1, "Masło 200G", "799", { quantity: 2, amount: "1598" })];
    expect(await buy(id, "BIEDRONKA 1234 SP. Z O.O.", today, lines, { requestKey })).toMatchObject({ status: "saved", replayed: false });
    expect(await buy(id, "BIEDRONKA 1234 SP. Z O.O.", today, lines, { requestKey })).toMatchObject({ status: "saved", replayed: true });
    const products = await listProductPrices(member.id, id, today);
    expect(products.map(({ name, last }) => [name, last.shop, last.day, last.baseMinor])).toEqual([["Masło", "Biedronka", today, 3995n], ["Mleko", "Biedronka", today, 349n]]);
    expect(await buy(id, "Przyszłość", addDays(today, 1), lines)).toEqual({ status: "expense", result: "invalid" });
    // A price the database refuses takes the expense and the list with it.
    await expect(buy(id, "Zepsuty", today, [price(0, "Zły", "0")])).rejects.toThrow();
    await expect(buy(id, "Zepsuty", today, [price(0, "Zły", "100", { quantity: 1e9 })])).rejects.toThrow();
    const { rows: [{ receipts, expenses, items }] } = await asApp(owner.id, `select
      (select count(*)::int from price_entries where household_id = $1) as receipts, (select count(*)::int from expenses where household_id = $1) as expenses,
      (select count(*)::int from shopping_list_items where household_id = $1) as items`, [id]);
    expect({ receipts, expenses, items }).toEqual({ receipts: 2, expenses: 1, items: 1 });
  });

  it("two people saving receipts with the same new products at once make one product", async () => {
    const id = await home();
    const results = await Promise.all(["Lidl", "Dino", "Aldi"].map((shop) => buy(id, shop, today, [price(0, "Kawa", "2000"), price(1, "Ryż", "500")])));
    expect(results.every(({ status }) => status === "saved")).toBe(true);
    expect((await listProductPrices(owner.id, id, today)).map(({ name }) => name)).toEqual(["Kawa", "Ryż"]);
  });

  it("a cancelled expense takes its prices out, a refund does not", async () => {
    const id = await home();
    await buy(id, "Lidl", addDays(today, -2), [price(0, "Mleko 1L", "300")]);
    await buy(id, "Dino", addDays(today, -1), [price(0, "Mleko 1L", "900")]);
    const milk = (await summary(id, "Mleko"))!;
    const [cheap, wrong] = (await readProduct(owner.id, milk.id, today))!.prices.rows;
    const adjust = { householdId: id, requestKey: randomUUID() };
    expect(await recordExpenseAdjustment(member.id, { ...adjust, expenseId: cheap.expenseId, kind: "refund", amountMinor: 100n, date: today })).toBe("saved");
    expect(await recordExpenseAdjustment(member.id, { ...adjust, expenseId: wrong.expenseId, kind: "cancellation", reason: "Pomyłka" })).toBe("saved");
    expect(await summary(id, "Mleko")).toMatchObject({ last: { shop: "Lidl", amountMinor: 300n }, range: null });
  });

  it("joins, splits and renames products, also for receipts to come", async () => {
    const id = await home();
    await buy(id, "Lidl", addDays(today, -3), [price(0, "Masło 200G", "800"), price(1, "Masło extra 200G", "900"), price(2, "Chleb", "500")]);
    const [butter, extra, bread] = await Promise.all(["Masło", "Masło extra", "Chleb"].map((name) => summary(id, name)));
    await joinProducts(member.id, butter!.id, extra!.id);
    await buy(id, "Lidl", today, [price(0, "MASŁO EXTRA 300G", "1200")]);
    const joined = (await readProduct(owner.id, butter!.id, today))!;
    expect(joined.prices.rows).toHaveLength(3);
    expect(joined.joined.map(({ label }) => label)).toEqual(["Masło extra"]);
    expect(await summary(id, "Masło extra")).toBeUndefined();
    await expect(joinProducts(member.id, butter!.id, extra!.id)).rejects.toBeInstanceOf(KitchenAccessError);

    const split = await splitName(owner.id, butter!.id, joined.joined[0].nameKey);
    expect((await readProduct(owner.id, split.id, today))!.prices.rows).toHaveLength(2);
    expect((await readProduct(owner.id, butter!.id, today))!.prices.rows).toHaveLength(1);
    await expect(splitName(owner.id, butter!.id, "maslo")).rejects.toBeInstanceOf(KitchenAccessError);

    expect(await renameProduct(owner.id, bread!.id, "masło")).toEqual({ status: "taken", name: "Masło" });
    expect(await renameProduct(owner.id, bread!.id, "Bochenek")).toEqual({ status: "saved" });
    await buy(id, "Lidl", today, [price(0, "bochenek", "600"), price(1, "chleb", "550")]);
    expect((await readProduct(owner.id, bread!.id, today))!.prices.rows).toHaveLength(3);

    // The last price deleted: the product is gone from the list and its name is free again.
    for (const row of (await readProduct(owner.id, split.id, today))!.prices.rows) await deletePrice(member.id, split.id, row.id);
    expect(await readProduct(owner.id, split.id, today)).toBeNull();
    expect(await renameProduct(owner.id, butter!.id, "Masło extra")).toEqual({ status: "saved" });
  });

  it("corrects a shop once or everywhere, without touching the expense", async () => {
    const id = await home();
    await buy(id, "SKLEP U ANI", addDays(today, -2), [price(0, "Mleko 1L", "300")]);
    await buy(id, "Zakupy spożywcze", addDays(today, -1), [price(0, "Mleko 1L", "310")]);
    const milk = (await summary(id, "Mleko"))!.id;
    const shops = async () => (await readProduct(owner.id, milk, today))!.prices.rows.map(({ shop }) => shop);
    const [ani, unknown] = (await readProduct(owner.id, milk, today))!.prices.rows;
    expect(await shops()).toEqual(["Sklep U Ani", null]);
    await correctShop(member.id, milk, unknown.expenseId, "Targ", true);
    await correctShop(member.id, milk, ani.expenseId, "Delikatesy", true);
    await buy(id, "Sklep u Ani", today, [price(0, "Mleko 1L", "320")]);
    expect(await shops()).toEqual(["Delikatesy", "Targ", "Delikatesy"]);
    await correctShop(member.id, milk, ani.expenseId, "Kiosk", false);
    expect(await shops()).toEqual(["Kiosk", "Targ", "Delikatesy"]);
    expect((await asApp(owner.id, "select title from expenses where id = $1", [ani.expenseId])).rows).toEqual([{ title: "SKLEP U ANI" }]);
  });

  it("estimates the items to buy by any joined name", async () => {
    const id = await home();
    await buy(id, "Lidl", today, [price(0, "Mleko UHT 1L", "350"), price(1, "Mleko", "400", { receiptName: "MLEKO 1L" })]);
    await joinProducts(owner.id, (await summary(id, "Mleko UHT"))!.id, (await summary(id, "Mleko"))!.id);
    await addShoppingItems(owner.id, id, [{ name: "mleka", quantity: 2, unit: "l" }, { name: "gwoździe", quantity: null, unit: null }]);
    const item = (await listShoppingItems(owner.id, id)).find(({ name }) => name === "mleka")!;
    expect(await readListPrices(member.id, id, today)).toEqual({ [item.id]: "750" });
    await expect(readListPrices(stranger.id, id, today)).rejects.toBeInstanceOf(KitchenAccessError);
  });

  it("is closed to anyone but active members, also in the database", async () => {
    const id = await home();
    await buy(id, "Lidl", today, [price(0, "Mleko 1L", "300"), price(1, "Ser", "500")]);
    const [milk, cheese] = await listProductPrices(owner.id, id, today);
    const [row] = (await readProduct(owner.id, milk.id, today))!.prices.rows;
    for (const attempt of [
      () => listProductPrices(stranger.id, id, today), () => joinProducts(stranger.id, milk.id, cheese.id), () => renameProduct(stranger.id, milk.id, "x"),
      () => deletePrice(stranger.id, milk.id, row.id), () => correctShop(stranger.id, milk.id, row.expenseId, "x", true),
    ]) await expect(attempt()).rejects.toBeInstanceOf(KitchenAccessError);
    expect(await readProduct(stranger.id, milk.id, today)).toBeNull();
    // A price of another product cannot be reached from another household either.
    const other = await household(stranger);
    for (const table of ["price_receipts", "price_products", "price_product_names", "price_entries", "price_shop_names"]) {
      expect((await asApp(stranger.id, `select * from ${table} where household_id = $1`, [id])).rows).toEqual([]);
      const { rows: [flags] } = await asApp(owner.id, "select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass", [table]);
      expect(flags).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    }
    await expect(asApp(stranger.id, "insert into price_products (household_id, name) values ($1, 'x')", [id])).rejects.toMatchObject({ code: "42501" });
    await expect(asApp(stranger.id, "insert into price_receipts (household_id, expense_id, recorded_by_user_id) values ($1, $2, $3)", [other, row.expenseId, stranger.id]))
      .rejects.toMatchObject({ code: "23503" });
    await expect(asApp(member.id, "update price_entries set amount_minor = 1 where household_id = $1", [id])).rejects.toMatchObject({ code: "42501" });
    await expect(asApp(member.id, "insert into price_receipts (household_id, expense_id, recorded_by_user_id) values ($1, $2, $3)", [id, row.expenseId, owner.id]))
      .rejects.toMatchObject({ code: "42501" });

    const { rows: [{ member_id: memberId }] } = await asApp(owner.id, "select user_id as member_id from budget_household_members($1) where user_id = $2", [id, member.id]);
    await auth.api.removeMember({ headers: owner.headers, body: { memberIdOrEmail: member.email, organizationId: id } });
    expect(memberId).toBe(member.id);
    await expect(listProductPrices(member.id, id, today)).rejects.toBeInstanceOf(KitchenAccessError);
    expect(await readProduct(member.id, milk.id, today)).toBeNull();
  });

  it("goes into the data export", async () => {
    const id = await home();
    await buy(id, "Lidl", today, [price(0, "Mleko 1L", "300")], { seller: "LIDL SP. Z O.O." });
    const data = await buildAccountExport(owner, [{ id, name: "Ceny testowe" }]);
    const { prices, budget } = data.households[0];
    expect(prices).toEqual({
      products: [{ id: expect.any(String), name: "Mleko", names: ["Mleko"] }],
      shopNames: [],
      receipts: [{
        expenseId: budget.expenses[0].id, date: today, seller: "LIDL SP. Z O.O.", shop: "Lidl",
        lines: [{ productId: prices.products[0].id, receiptName: "MLEKO 1L", quantity: 1, unit: "szt", amountMinor: "300" }],
      }],
    });
  });
});
