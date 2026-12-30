import { and, asc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import type { AppTransaction } from "../../db/database";
import { readExpenseLabels, type ExpenseLabel } from "../budget/expenses";
import { recipeIngredients, recipes, shoppingListItems } from "../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "./access";
import { guessAisle } from "./aisles";
import { itemKey, itemNameKey, mergeIntoList, mergeTargets } from "./merge";
import {
  recipeServingsSchema, recipeShoppingItemsSchema, shoppingItemInputSchema, updateShoppingItemSchema,
  type RecipeShoppingItemInput, type ShoppingItemInput, type ShoppingItemUpdate,
} from "./validation";

export { KitchenAccessError } from "./access";

export const listShoppingItems = (userId: string, householdId: string) =>
  readShoppingList(userId, householdId).then(({ items }) => items);

/** The list and when it was read, by the database's clock like each row's `updatedAt`. */
export function readShoppingList(userId: string, householdId: string) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const { rows: [{ now }] } = await tx.execute<{ now: string }>(sql`select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`);
    const rows = await tx.select({ ...getTableColumns(shoppingListItems), recipeTitle: recipes.title }).from(shoppingListItems)
      .leftJoin(recipes, and(eq(recipes.id, shoppingListItems.recipeId), eq(recipes.householdId, shoppingListItems.householdId)))
      .where(eq(shoppingListItems.householdId, householdId))
      .orderBy(asc(shoppingListItems.checked), asc(shoppingListItems.aisle), asc(shoppingListItems.createdAt), asc(shoppingListItems.id));
    // A settled item shows its expense ("Biedronka · zakup 45,20 zł"); the budget says whether it was cancelled.
    const labels = await readExpenseLabels(tx, householdId, rows.flatMap(({ expenseId }) => expenseId ? [expenseId] : []));
    const items = rows.map((row) => {
      const expense = row.expenseId ? labels.get(row.expenseId) ?? null : null;
      return { ...row, expense, settled: isSettled(row.expenseId, labels) };
    });
    return { items, readAt: now };
  });
}

/**
 * What a receipt read in Zakupy may match its lines to (`/zakupy/paragon`): the household's items to buy, then the
 * bought ones without an expense, in the list's order, each with its version at this read. Read by the server, never
 * taken from the browser.
 */
export function listReceiptCandidates(userId: string, householdId: string) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const rows = await tx.select({
      id: shoppingListItems.id, name: shoppingListItems.name, quantity: shoppingListItems.quantity, unit: shoppingListItems.unit,
      checked: shoppingListItems.checked, checkedAt: shoppingListItems.checkedAt, updatedAt: shoppingListItems.updatedAt,
      expenseId: shoppingListItems.expenseId,
    }).from(shoppingListItems).where(eq(shoppingListItems.householdId, householdId))
      .orderBy(asc(shoppingListItems.checked), asc(shoppingListItems.aisle), asc(shoppingListItems.createdAt), asc(shoppingListItems.id));
    const labels = await readExpenseLabels(tx, householdId, rows.flatMap(({ expenseId }) => expenseId ? [expenseId] : []));
    return rows.filter((row) => !row.checked || !isSettled(row.expenseId, labels))
      // The version the sheet's save is checked against, as the list page gives it (`checkedAt` bought, `updatedAt` to buy).
      .map(({ id, name, quantity, unit, checked, checkedAt, updatedAt }) => ({
        id, name, quantity, unit, checked, version: (checked && checkedAt ? checkedAt : updatedAt).toISOString(),
      }));
  });
}

/**
 * Whether a bought item counts as settled: linked to an expense that was not cancelled. An item whose expense was
 * cancelled goes back to settling (the bar, the sheet), and a new expense may take its link over.
 */
export function isSettled(expenseId: string | null, labels: ReadonlyMap<string, ExpenseLabel>): boolean {
  return expenseId !== null && labels.get(expenseId)?.cancelled !== true;
}

/** A row's next `updatedAt`. Always later than the one before, also when the database's clock was set back: it is the version. */
export const nextVersion = sql`greatest(now(), ${shoppingListItems.updatedAt} + interval '1 millisecond')`;

export function lockShoppingList(tx: AppTransaction, householdId: string) {
  // The household lock also covers the empty list, where there are no rows to lock yet.
  return tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('kitchen-shopping:' || ${householdId}, 0))`);
}

/**
 * The caller must check membership, validate the items and hold the shopping list lock. Returns the row each product
 * went to, by `itemKey`.
 */
export async function mergeShoppingItemsInTx(
  tx: AppTransaction, userId: string, householdId: string, incoming: ShoppingItemInput[], recipeId?: string,
): Promise<Map<string, { itemId: string; inserted: boolean }>> {
  // A transferred row represents stock already counted, even if someone unchecks it later.
  const existing = await tx.select({
    id: shoppingListItems.id,
    name: shoppingListItems.name,
    quantity: shoppingListItems.quantity,
    unit: shoppingListItems.unit,
    checked: shoppingListItems.checked,
  }).from(shoppingListItems).where(and(eq(shoppingListItems.householdId, householdId), isNull(shoppingListItems.transferredAt)))
    .orderBy(asc(shoppingListItems.createdAt), asc(shoppingListItems.id)).for("update");
  const { updates, inserts } = mergeIntoList(existing, incoming);
  const targets = mergeTargets(existing);
  const rows = new Map<string, { itemId: string; inserted: boolean }>(incoming.flatMap(({ name, unit }) => {
    const key = itemKey(name, unit);
    const target = targets.get(key);
    return target ? [[key, { itemId: target.id, inserted: false }] as const] : [];
  }));
  const quantitySchema = shoppingItemInputSchema.shape.quantity;
  for (const { id, quantity } of updates) {
    const [updated] = await tx.update(shoppingListItems).set({ quantity: quantitySchema.parse(quantity), updatedAt: nextVersion })
      .where(eq(shoppingListItems.id, id)).returning({ id: shoppingListItems.id });
    if (!updated) throw new KitchenAccessError();
  }
  if (inserts.length > 0) {
    const inserted = await tx.insert(shoppingListItems).values(inserts.map((item) => ({
      ...item,
      quantity: quantitySchema.parse(item.quantity),
      aisle: item.aisle ?? guessAisle(item.name),
      householdId,
      addedByUserId: userId,
      recipeId,
    }))).returning({ id: shoppingListItems.id, name: shoppingListItems.name, unit: shoppingListItems.unit });
    for (const { id, name, unit } of inserted) rows.set(itemKey(name, unit), { itemId: id, inserted: true });
  }
  return rows;
}

export function addShoppingItems(
  userId: string, householdId: string, items: ShoppingItemInput[], recipeId?: string,
): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const incoming = items.map((item) => shoppingItemInputSchema.parse(item));

    await lockShoppingList(tx, householdId);
    if (recipeId) {
      const [recipe] = await tx.select({ id: recipes.id }).from(recipes)
        .where(and(eq(recipes.id, recipeId), eq(recipes.householdId, householdId))).for("key share");
      if (!recipe) throw new KitchenAccessError();
    }

    await mergeShoppingItemsInTx(tx, userId, householdId, incoming, recipeId);
  });
}

/** Someone has edited the recipe since the page was read: an edit gives its ingredients new ids. */
export class RecipeChangedError extends Error {}

export function addRecipeToList(
  userId: string, householdId: string, recipeId: string, servings: number, items: RecipeShoppingItemInput[],
): Promise<{ recipeTitle: string; addedCount: number }> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    recipeServingsSchema.parse(servings);
    const selection = recipeShoppingItemsSchema.parse(items);

    await lockShoppingList(tx, householdId);
    // Recipe edits replace ingredient rows, so lock the recipe before checking their identities.
    const [recipe] = await tx.select({ title: recipes.title }).from(recipes)
      .where(and(eq(recipes.id, recipeId), eq(recipes.householdId, householdId))).for("no key update");
    if (!recipe) throw new KitchenAccessError();

    const ingredients = await tx.select({ id: recipeIngredients.id, name: recipeIngredients.name })
      .from(recipeIngredients).where(and(
        eq(recipeIngredients.recipeId, recipeId),
        inArray(recipeIngredients.id, selection.map(({ ingredientId }) => ingredientId)),
      ));
    if (ingredients.length !== selection.length) throw new RecipeChangedError();
    const names = new Map(ingredients.map(({ id, name }) => [id, name.trim()]));

    for (const { ingredientId, name, rememberName } of selection) {
      if (!rememberName) continue;
      const [updated] = await tx.update(recipeIngredients)
        .set({ shoppingName: name === names.get(ingredientId) ? null : name })
        .where(eq(recipeIngredients.id, ingredientId)).returning({ id: recipeIngredients.id });
      if (!updated) throw new KitchenAccessError();
    }

    await mergeShoppingItemsInTx(tx, userId, householdId, selection.map(({ name, quantity, unit }) => ({
      name, quantity, unit,
    })), recipeId);
    return { recipeTitle: recipe.title, addedCount: selection.length };
  });
}

/** What ticking an item off, or back on, writes to its row. */
export function checkedColumns(checked: boolean) {
  return {
    checked,
    checkedAt: checked ? sql`coalesce(${shoppingListItems.checkedAt}, now())` : null,
    // Un-ticking means the item is to buy again, so a later purchase can be moved to the pantry and settled once
    // more. The expense itself stays in the budget, and what its receipt said was bought belongs to that purchase.
    ...(checked ? {} : { transferredAt: null, expenseId: null, boughtQuantity: null, boughtUnit: null }),
    updatedAt: nextVersion,
  };
}

/** The list's form without JavaScript; the hydrated list saves through its queue (`changes/service.ts`). */
export function setShoppingItemChecked(userId: string, itemId: string, checked: boolean): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const [updated] = await tx.update(shoppingListItems).set(checkedColumns(checked))
      .where(eq(shoppingListItems.id, itemId)).returning({ id: shoppingListItems.id });
    if (!updated) throw new KitchenAccessError();
  });
}

export function updateShoppingItem(userId: string, itemId: string, input: ShoppingItemUpdate): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const values = updateShoppingItemSchema.parse(input);
    const [current] = await tx.select({ name: shoppingListItems.name }).from(shoppingListItems)
      .where(eq(shoppingListItems.id, itemId)).for("update");
    if (!current) throw new KitchenAccessError();
    // Renamed to another product ("mleko" → "jogurt"): what the receipt said was bought belonged to the old one. A new
    // aisle, a planned amount or "Mleko" for "mleko" keep it.
    const otherProduct = itemNameKey(values.name) !== itemNameKey(current.name);
    const [updated] = await tx.update(shoppingListItems)
      .set({ ...values, ...(otherProduct ? { boughtQuantity: null, boughtUnit: null } : {}), updatedAt: nextVersion })
      .where(eq(shoppingListItems.id, itemId)).returning({ id: shoppingListItems.id });
    if (!updated) throw new KitchenAccessError();
  });
}

export function deleteShoppingItem(userId: string, itemId: string): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const [deleted] = await tx.delete(shoppingListItems).where(eq(shoppingListItems.id, itemId))
      .returning({ id: shoppingListItems.id });
    if (!deleted) throw new KitchenAccessError();
  });
}

/** A bought item as the "Wyczyść kupione" confirmation showed it. */
export type ShownBoughtItem = { id: string; settled: boolean };

/**
 * Removes the bought items. With `shown` (what the confirmation listed), only when the bought items are still exactly
 * those, settled or not as shown: otherwise nothing is removed and the answer is `"stale"`, so the person confirms
 * what is there now (e.g. someone ticked another item without an expense in the meantime).
 */
export function clearCheckedItems(userId: string, householdId: string, shown?: readonly ShownBoughtItem[]): Promise<number | "stale"> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    await lockShoppingList(tx, householdId);
    if (shown) {
      const bought = await tx.select({ id: shoppingListItems.id, expenseId: shoppingListItems.expenseId }).from(shoppingListItems)
        .where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.checked, true))).for("update");
      const labels = await readExpenseLabels(tx, householdId, bought.flatMap(({ expenseId }) => expenseId ? [expenseId] : []));
      const expected = new Map(shown.map(({ id, settled }) => [id, settled]));
      const same = bought.length === expected.size
        && bought.every(({ id, expenseId }) => expected.get(id) === isSettled(expenseId, labels));
      if (!same) return "stale";
    }
    const result = await tx.delete(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.checked, true)));
    return result.rowCount ?? 0;
  });
}

export type ShoppingItem = Awaited<ReturnType<typeof listShoppingItems>>[number];
