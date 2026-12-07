import { and, asc, eq, sql } from "drizzle-orm";
import { recipes, shoppingListItems } from "../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "./access";
import { guessAisle } from "./aisles";
import { mergeIntoList } from "./merge";
import { shoppingItemInputSchema, updateShoppingItemSchema, type ShoppingItemInput, type ShoppingItemUpdate } from "./validation";

export { KitchenAccessError } from "./access";

export function listShoppingItems(userId: string, householdId: string) {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    return tx.select().from(shoppingListItems).where(eq(shoppingListItems.householdId, householdId))
      .orderBy(asc(shoppingListItems.checked), asc(shoppingListItems.aisle), asc(shoppingListItems.createdAt), asc(shoppingListItems.id));
  });
}

export function addShoppingItems(
  userId: string, householdId: string, items: ShoppingItemInput[], recipeId?: string,
): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const incoming = items.map((item) => shoppingItemInputSchema.parse(item));

    // The household lock also covers the empty list, where there are no rows to lock yet.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('kitchen-shopping:' || ${householdId}, 0))`);
    if (recipeId) {
      const [recipe] = await tx.select({ id: recipes.id }).from(recipes)
        .where(and(eq(recipes.id, recipeId), eq(recipes.householdId, householdId))).for("key share");
      if (!recipe) throw new KitchenAccessError();
    }

    const existing = await tx.select({
      id: shoppingListItems.id,
      name: shoppingListItems.name,
      quantity: shoppingListItems.quantity,
      unit: shoppingListItems.unit,
      checked: shoppingListItems.checked,
    }).from(shoppingListItems).where(eq(shoppingListItems.householdId, householdId))
      .orderBy(asc(shoppingListItems.createdAt), asc(shoppingListItems.id)).for("update");
    const { updates, inserts } = mergeIntoList(existing, incoming);
    for (const { id, quantity } of updates) {
      const [updated] = await tx.update(shoppingListItems).set({ quantity, updatedAt: sql`now()` })
        .where(eq(shoppingListItems.id, id)).returning({ id: shoppingListItems.id });
      if (!updated) throw new KitchenAccessError();
    }
    if (inserts.length > 0) {
      await tx.insert(shoppingListItems).values(inserts.map((item) => ({
        ...item,
        aisle: item.aisle ?? guessAisle(item.name),
        householdId,
        addedByUserId: userId,
        recipeId,
      })));
    }
  });
}

export function setShoppingItemChecked(userId: string, itemId: string, checked: boolean): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const [updated] = await tx.update(shoppingListItems).set({
      checked,
      checkedAt: checked ? sql`coalesce(${shoppingListItems.checkedAt}, now())` : null,
      updatedAt: sql`now()`,
    }).where(eq(shoppingListItems.id, itemId)).returning({ id: shoppingListItems.id });
    if (!updated) throw new KitchenAccessError();
  });
}

export function updateShoppingItem(userId: string, itemId: string, input: ShoppingItemUpdate): Promise<void> {
  return asKitchenUser(userId, async (tx) => {
    const values = updateShoppingItemSchema.parse(input);
    const [updated] = await tx.update(shoppingListItems).set({ ...values, updatedAt: sql`now()` })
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

export function clearCheckedItems(userId: string, householdId: string): Promise<number> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const result = await tx.delete(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.checked, true)));
    return result.rowCount ?? 0;
  });
}

export type ShoppingItem = Awaited<ReturnType<typeof listShoppingItems>>[number];
