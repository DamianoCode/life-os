import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { AppTransaction } from "../../../db/database";
import { shoppingListItems } from "../../../db/kitchen-schema";
import { priceEntries, priceProductNames, priceProducts, priceReceipts, priceShopNames } from "../../../db/price-schema";
import { addDays } from "../../../lib/iso-day";
import { readPurchases } from "../../budget/expenses";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "../access";
import { priceLinesSchema, type ReceiptPrices } from "./input";
import { productKey, withoutPackage } from "./package";
import { resolveShop, shopKey } from "./shops";
import { estimateItem, productPrices, summarize, type PriceRow, type PriceSummary, type ProductPrices } from "./stats";

/** Names, joins and corrections of one household change one after another. Taken after the shopping list lock, never before it. */
const lockPrices = (tx: AppTransaction, householdId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('kitchen-prices:' || ${householdId}, 0))`);

/**
 * Keeps a receipt's prices with its new expense, in the caller's transaction: all or nothing. The caller has checked the
 * membership and made sure that this is no retry (`settleShoppingExpense`).
 */
export async function recordReceiptPricesInTx(
  tx: AppTransaction, userId: string, householdId: string, expenseId: string, { seller, lines: input }: ReceiptPrices,
): Promise<void> {
  const lines = priceLinesSchema.parse(input).map((line) => ({ ...line, nameKey: productKey(line.name) })).filter(({ nameKey }) => nameKey);
  if (lines.length === 0) return;
  await lockPrices(tx, householdId);
  await ensureNames(tx, householdId, new Map(lines.map(({ nameKey, name }) => [nameKey, withoutPackage(name)])));
  await tx.insert(priceReceipts).values({ householdId, expenseId, seller, recordedByUserId: userId });
  await tx.insert(priceEntries).values(lines.map(({ position, nameKey, receiptName, quantity, unit, amount }) => ({
    householdId, expenseId, position, nameKey, receiptName, quantity, unit, amountMinor: BigInt(amount),
  })));
}

/** Names seen for the first time become products of their own; the rest keep the product a person may have chosen. */
async function ensureNames(tx: AppTransaction, householdId: string, names: ReadonlyMap<string, string>) {
  const known = await tx.select({ nameKey: priceProductNames.nameKey }).from(priceProductNames)
    .where(and(eq(priceProductNames.householdId, householdId), inArray(priceProductNames.nameKey, [...names.keys()])));
  const missing = [...names].filter(([key]) => !known.some(({ nameKey }) => nameKey === key))
    .map(([nameKey, label]) => ({ nameKey, label, productId: crypto.randomUUID() }));
  if (missing.length === 0) return;
  await tx.insert(priceProducts).values(missing.map(({ productId, label }) => ({ id: productId, householdId, name: label })));
  await tx.insert(priceProductNames).values(missing.map((row) => ({ householdId, ...row })));
}

type ProductRow = PriceRow & { productId: string; nameKey: string };

/** Lines of the given products (or all) whose expense was not cancelled, oldest first. */
async function readRows(tx: AppTransaction, householdId: string, { productIds, savedSince }: { productIds?: readonly string[]; savedSince?: string } = {}) {
  if (productIds?.length === 0) return [];
  // Names first: the prices are then found by their index instead of read whole.
  const nameKeys = productIds && (await tx.select({ nameKey: priceProductNames.nameKey }).from(priceProductNames)
    .where(and(eq(priceProductNames.householdId, householdId), inArray(priceProductNames.productId, [...productIds])))).map(({ nameKey }) => nameKey);
  const lines = await tx.select({
    id: priceEntries.id, expenseId: priceEntries.expenseId, nameKey: priceEntries.nameKey, productId: priceProductNames.productId,
    receiptName: priceEntries.receiptName, quantity: priceEntries.quantity, unit: priceEntries.unit, amountMinor: priceEntries.amountMinor,
    position: priceEntries.position, seller: priceReceipts.seller, shop: priceReceipts.shop, savedAt: priceReceipts.createdAt,
  }).from(priceEntries)
    .innerJoin(priceProductNames, and(eq(priceProductNames.householdId, priceEntries.householdId), eq(priceProductNames.nameKey, priceEntries.nameKey)))
    .innerJoin(priceReceipts, and(eq(priceReceipts.householdId, priceEntries.householdId), eq(priceReceipts.expenseId, priceEntries.expenseId)))
    .where(and(
      eq(priceEntries.householdId, householdId),
      nameKeys ? inArray(priceEntries.nameKey, nameKeys) : undefined,
      savedSince ? gte(priceReceipts.createdAt, new Date(`${savedSince}T00:00:00Z`)) : undefined,
    ));
  if (lines.length === 0) return [];
  const purchases = await readPurchases(tx, householdId, lines.map(({ expenseId }) => expenseId));
  const corrections = new Map((await tx.select().from(priceShopNames).where(eq(priceShopNames.householdId, householdId)))
    .map((row) => [row.shopKey, row.name]));
  return lines.flatMap(({ seller, shop, savedAt, position, ...line }) => {
    const purchase = purchases.get(line.expenseId);
    if (!purchase || purchase.cancelled) return [];
    return [{ ...line, day: purchase.day, shop: resolveShop({ title: purchase.title, seller, shop }, corrections), savedAt, position }];
  }).sort((a, b) => a.day.localeCompare(b.day) || a.savedAt.getTime() - b.savedAt.getTime() || a.position - b.position)
    .map(({ savedAt: _, position: __, ...row }): ProductRow => row);
}

export type ProductSummary = PriceSummary & { id: string; name: string; otherNames: string[] };

/**
 * Products with a price, by name, in the caller's transaction. `accepts` picks them by all their names before any price is
 * read (the search).
 */
export async function readProductSummaries(
  tx: AppTransaction, householdId: string, today: string, accepts?: (name: string, otherNames: string[]) => boolean,
): Promise<ProductSummary[]> {
  const names = Map.groupBy(await tx.select({ productId: priceProductNames.productId, label: priceProductNames.label }).from(priceProductNames)
    .where(eq(priceProductNames.householdId, householdId)), ({ productId }) => productId);
  const products = (await tx.select({ id: priceProducts.id, name: priceProducts.name }).from(priceProducts).where(eq(priceProducts.householdId, householdId)))
    .map(({ id, name }) => ({ id, name, otherNames: (names.get(id) ?? []).map(({ label }) => label).filter((label) => label !== name) }))
    .filter(({ name, otherNames }) => !accepts || accepts(name, otherNames));
  const rows = Map.groupBy(await readRows(tx, householdId, accepts ? { productIds: products.map(({ id }) => id) } : {}), ({ productId }) => productId);
  return products.flatMap((product) => {
    const summary = summarize(productPrices(rows.get(product.id) ?? [], today), today);
    return summary ? [{ ...summary, ...product }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, "pl"));
}

/** Every product with a price, by name. */
export function listProductPrices(userId: string, householdId: string, today: string): Promise<ProductSummary[]> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    return readProductSummaries(tx, householdId, today);
  });
}

export type ProductDetails = {
  id: string; householdId: string; name: string;
  /** Joined names that can be split off again. */
  joined: { nameKey: string; label: string }[];
  prices: ProductPrices;
  /** Other products with a price, to join with. */
  others: { id: string; name: string }[];
};

/** `null`: no such product, no price left, or no access. */
export function readProduct(userId: string, productId: string, today: string): Promise<ProductDetails | null> {
  return asKitchenUser(userId, async (tx) => {
    const [product] = await tx.select({ id: priceProducts.id, householdId: priceProducts.householdId, name: priceProducts.name })
      .from(priceProducts).where(eq(priceProducts.id, productId));
    if (!product) return null;
    const { householdId } = product;
    const rows = await readRows(tx, householdId, { productIds: [productId] });
    if (rows.length === 0) return null;
    const names = await tx.select({ nameKey: priceProductNames.nameKey, label: priceProductNames.label }).from(priceProductNames)
      .where(and(eq(priceProductNames.householdId, householdId), eq(priceProductNames.productId, productId)));
    const { rows: others } = await tx.execute<{ id: string; name: string }>(sql`
      select p.id, p.name from public.price_products as p
      where p.household_id = ${householdId} and p.id <> ${productId} and exists (
        select 1 from public.price_product_names as n
        join public.price_entries as e on e.household_id = n.household_id and e.name_key = n.name_key
        where n.household_id = p.household_id and n.product_id = p.id)
    `);
    const own = productKey(product.name);
    return {
      ...product,
      joined: names.length > 1 ? names.filter(({ nameKey }) => nameKey !== own).sort((a, b) => a.label.localeCompare(b.label, "pl")) : [],
      prices: productPrices(rows, today),
      others: others.sort((a, b) => a.name.localeCompare(b.name, "pl")),
    };
  });
}

/** What the items to buy usually cost, by item id, in grosze as text. Never part of the list saved on the device. */
export type ListPrices = Record<string, string>;

/**
 * Prices for the open list. Reads only products on it and receipts of the recent months, and gives up after a second:
 * the list never waits for prices.
 */
export function readListPrices(userId: string, householdId: string, today: string): Promise<ListPrices> {
  return asKitchenUser(userId, async (tx) => {
    await tx.execute(sql`set local statement_timeout = '1s'`);
    await requireKitchenMembership(tx, householdId);
    const items = await tx.select({ id: shoppingListItems.id, name: shoppingListItems.name, quantity: shoppingListItems.quantity, unit: shoppingListItems.unit })
      .from(shoppingListItems).where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.checked, false)));
    if (items.length === 0) return {};
    const keys = new Map(items.map((item) => [item.id, productKey(item.name)]));
    const names = await tx.select({ nameKey: priceProductNames.nameKey, productId: priceProductNames.productId }).from(priceProductNames)
      .where(and(eq(priceProductNames.householdId, householdId), inArray(priceProductNames.nameKey, [...new Set(keys.values())])));
    const productOf = new Map(names.map(({ nameKey, productId }) => [nameKey, productId]));
    // An expense is never dated after the day it was saved, so older rows are older purchases too.
    const rows = await readRows(tx, householdId, { productIds: [...new Set(productOf.values())], savedSince: addDays(today, -190) });
    const prices = new Map([...Map.groupBy(rows, ({ productId }) => productId)].map(([id, list]) => [id, productPrices(list, today)]));
    return Object.fromEntries(items.flatMap((item) => {
      const product = prices.get(productOf.get(keys.get(item.id)!) ?? "");
      const estimate = product && estimateItem(product, item, today);
      return estimate ? [[item.id, String(estimate)]] : [];
    }));
  });
}

/** Runs a change of one product under the household's price lock. */
function changeProduct<T>(userId: string, productId: string, change: (tx: AppTransaction, product: { householdId: string; name: string }) => Promise<T>) {
  return asKitchenUser(userId, async (tx) => {
    const [found] = await tx.select({ householdId: priceProducts.householdId }).from(priceProducts).where(eq(priceProducts.id, productId));
    if (!found) throw new KitchenAccessError();
    await lockPrices(tx, found.householdId);
    // Read again: it may have been joined to another one while this waited.
    const [product] = await tx.select({ householdId: priceProducts.householdId, name: priceProducts.name }).from(priceProducts).where(eq(priceProducts.id, productId));
    if (!product) throw new KitchenAccessError();
    return change(tx, product);
  });
}

/** Moves every name of one product to another and drops the empty one. */
async function moveNames(tx: AppTransaction, householdId: string, from: string, to: string) {
  await tx.update(priceProductNames).set({ productId: to })
    .where(and(eq(priceProductNames.householdId, householdId), eq(priceProductNames.productId, from)));
  await tx.delete(priceProducts).where(and(eq(priceProducts.householdId, householdId), eq(priceProducts.id, from)));
}

/** Joins the product `otherId` into `productId`, which keeps its name. Also for receipts to come. */
export function joinProducts(userId: string, productId: string, otherId: string): Promise<{ name: string; otherName: string }> {
  return changeProduct(userId, productId, async (tx, { householdId, name }) => {
    const [other] = await tx.select({ name: priceProducts.name }).from(priceProducts)
      .where(and(eq(priceProducts.householdId, householdId), eq(priceProducts.id, otherId)));
    if (!other || otherId === productId) throw new KitchenAccessError();
    await moveNames(tx, householdId, otherId, productId);
    return { name, otherName: other.name };
  });
}

/** Makes a joined name a product of its own again, with its prices. */
export function splitName(userId: string, productId: string, nameKey: string): Promise<{ id: string; name: string }> {
  return changeProduct(userId, productId, async (tx, { householdId }) => {
    const names = await tx.select().from(priceProductNames)
      .where(and(eq(priceProductNames.householdId, householdId), eq(priceProductNames.productId, productId)));
    const name = names.find((row) => row.nameKey === nameKey);
    if (!name || names.length < 2) throw new KitchenAccessError();
    const id = crypto.randomUUID();
    await tx.insert(priceProducts).values({ id, householdId, name: name.label });
    await tx.update(priceProductNames).set({ productId: id })
      .where(and(eq(priceProductNames.householdId, householdId), eq(priceProductNames.nameKey, nameKey)));
    return { id, name: name.label };
  });
}

/**
 * Renames a product. The new name also means this product from now on (on the list and on receipts). `taken`: another
 * product with prices has it already, and only a person can say that they are the same.
 */
export function renameProduct(userId: string, productId: string, name: string): Promise<{ status: "saved" } | { status: "taken"; name: string }> {
  return changeProduct(userId, productId, async (tx, { householdId }) => {
    const nameKey = productKey(name);
    const [owner] = await tx.select({ productId: priceProductNames.productId, name: priceProducts.name }).from(priceProductNames)
      .innerJoin(priceProducts, and(eq(priceProducts.householdId, priceProductNames.householdId), eq(priceProducts.id, priceProductNames.productId)))
      .where(and(eq(priceProductNames.householdId, householdId), eq(priceProductNames.nameKey, nameKey)));
    if (!owner) await tx.insert(priceProductNames).values({ householdId, nameKey, label: name, productId });
    else if (owner.productId !== productId) {
      if ((await readRows(tx, householdId, { productIds: [owner.productId] })).length > 0) return { status: "taken" as const, name: owner.name };
      // Left without prices (deleted or cancelled): nobody sees it, so its names come along.
      await moveNames(tx, householdId, owner.productId, productId);
    }
    await tx.update(priceProducts).set({ name }).where(and(eq(priceProducts.householdId, householdId), eq(priceProducts.id, productId)));
    return { status: "saved" as const };
  });
}

/** Deletes one wrong price. The expense stays as it is. `last`: the product has no price left. */
export function deletePrice(userId: string, productId: string, entryId: string): Promise<{ last: boolean }> {
  return changeProduct(userId, productId, async (tx, { householdId }) => {
    const [deleted] = await tx.delete(priceEntries).where(and(eq(priceEntries.householdId, householdId), eq(priceEntries.id, entryId)))
      .returning({ id: priceEntries.id });
    if (!deleted) throw new KitchenAccessError();
    return { last: (await readRows(tx, householdId, { productIds: [productId] })).length === 0 };
  });
}

/**
 * Corrects the shop of a receipt: only there, or for every receipt whose shop the app calls the same (`always`), also
 * future ones. A receipt whose shop is not known can only be corrected on its own.
 */
export function correctShop(userId: string, productId: string, expenseId: string, name: string, always: boolean): Promise<void> {
  return changeProduct(userId, productId, async (tx, { householdId }) => {
    const receipt = and(eq(priceReceipts.householdId, householdId), eq(priceReceipts.expenseId, expenseId));
    const [row] = await tx.select({ seller: priceReceipts.seller }).from(priceReceipts).where(receipt);
    const purchase = row && (await readPurchases(tx, householdId, [expenseId])).get(expenseId);
    if (!row || !purchase) throw new KitchenAccessError();
    const guess = resolveShop({ title: purchase.title, seller: row.seller, shop: null }, new Map());
    if (always && guess) {
      await tx.insert(priceShopNames).values({ householdId, shopKey: shopKey(guess), name })
        .onConflictDoUpdate({ target: [priceShopNames.householdId, priceShopNames.shopKey], set: { name } });
    }
    await tx.update(priceReceipts).set({ shop: always && guess ? null : name }).where(receipt);
  });
}

/** For the data export: every kept price, also of cancelled expenses, with the shop and product as shown. */
export async function readPricesForExport(tx: AppTransaction, householdId: string) {
  const products = await tx.select({ id: priceProducts.id, name: priceProducts.name }).from(priceProducts)
    .where(eq(priceProducts.householdId, householdId)).orderBy(priceProducts.name, priceProducts.id);
  const names = await tx.select().from(priceProductNames).where(eq(priceProductNames.householdId, householdId)).orderBy(priceProductNames.label);
  const corrections = await tx.select().from(priceShopNames).where(eq(priceShopNames.householdId, householdId)).orderBy(priceShopNames.shopKey);
  const receipts = await tx.select().from(priceReceipts).where(eq(priceReceipts.householdId, householdId));
  const entries = await tx.select().from(priceEntries).where(eq(priceEntries.householdId, householdId)).orderBy(priceEntries.expenseId, priceEntries.position);
  const purchases = await readPurchases(tx, householdId, receipts.map(({ expenseId }) => expenseId));
  const productOf = new Map(names.map(({ nameKey, productId }) => [nameKey, productId]));
  const renamed = new Map(corrections.map((row) => [row.shopKey, row.name]));
  const namesOf = Map.groupBy(names, ({ productId }) => productId);
  const linesOf = Map.groupBy(entries, ({ expenseId }) => expenseId);
  return {
    products: products.map(({ id, name }) => ({ id, name, names: (namesOf.get(id) ?? []).map(({ label }) => label) })),
    shopNames: corrections.map(({ shopKey: from, name }) => ({ from, name })),
    receipts: receipts.flatMap(({ expenseId, seller, shop }) => {
      const purchase = purchases.get(expenseId);
      return purchase ? [{
        expenseId, date: purchase.day, seller, shop: resolveShop({ title: purchase.title, seller, shop }, renamed),
        lines: (linesOf.get(expenseId) ?? []).map((line) => ({
          productId: productOf.get(line.nameKey) ?? null, receiptName: line.receiptName, quantity: line.quantity, unit: line.unit, amountMinor: String(line.amountMinor),
        })),
      }] : [];
    }).sort((a, b) => a.date.localeCompare(b.date) || a.expenseId.localeCompare(b.expenseId)),
  };
}
