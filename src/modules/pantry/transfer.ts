import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { shoppingListItems } from "../../db/kitchen-schema";
import { lockShoppingList } from "../kitchen/shopping";
import { asPantryUser, PantryAccessError, requirePantryMembership } from "./access";
import { planPantryAdd } from "./add";
import { guessLocation } from "./locations";
import { pantryAddItemsSchema, transferShoppingToPantrySchema, type TransferShoppingToPantryInput } from "./validation";
import { applyAdd, claimPantryOperation, lockPantry, lockPantryRows } from "./write";

/**
 * The rows that changed since the sheet showed them (other `updated_at`: a receipt's amount saved, a rename, a new list
 * amount), so its suggestion is stale. Thrown inside the transaction, so the claimed request key goes back with it and
 * the same form can be sent again once the sheet shows the list as it is.
 */
export class PantryTransferStaleError extends Error {
  constructor(readonly items: readonly { id: string; name: string }[]) {
    super("Shopping rows changed since the transfer sheet showed them");
  }
}

export function transferShoppingToPantry(
  userId: string, householdId: string, input: TransferShoppingToPantryInput,
): Promise<{ added: number; skipped: number; replayed: boolean }> {
  return asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    const { requestKey, items } = transferShoppingToPantrySchema.parse(input);

    // Global lock order for operations that touch both lists: shopping, then pantry.
    await lockShoppingList(tx, householdId);
    await lockPantry(tx, householdId);
    if (!(await claimPantryOperation(tx, userId, householdId, requestKey, "transfer"))) {
      return { added: 0, skipped: 0, replayed: true };
    }

    const rows = await tx.select({
      id: shoppingListItems.id, name: shoppingListItems.name, transferredAt: shoppingListItems.transferredAt,
      updatedAt: shoppingListItems.updatedAt,
    }).from(shoppingListItems).where(and(
      eq(shoppingListItems.householdId, householdId),
      eq(shoppingListItems.checked, true),
      inArray(shoppingListItems.id, items.map(({ shoppingItemId }) => shoppingItemId)),
    )).orderBy(asc(shoppingListItems.id)).for("update");
    const byId = new Map(rows.map((row) => [row.id, row]));
    // After the retry check above, so a sent-again transfer is recognised first. Compared in JavaScript: the database
    // keeps microseconds, the sheet's value milliseconds. A row transferred meanwhile is skipped below, not stale.
    const stale = items.flatMap(({ shoppingItemId, version }) => {
      const row = byId.get(shoppingItemId);
      return row && row.transferredAt === null && version !== undefined && row.updatedAt.toISOString() !== version
        ? [{ id: row.id, name: row.name }] : [];
    });
    if (stale.length > 0) throw new PantryTransferStaleError(stale);
    const transferredIds: string[] = [];
    const additions = pantryAddItemsSchema.parse(items.flatMap(({ shoppingItemId, location, version: _version, ...details }) => {
      const row = byId.get(shoppingItemId);
      if (!row) throw new PantryAccessError();
      if (row.transferredAt !== null) return [];
      transferredIds.push(row.id);
      return [{ ...details, name: row.name, location: location ?? guessLocation(row.name) }];
    }));

    if (transferredIds.length > 0) {
      const existing = await lockPantryRows(tx, householdId);
      await applyAdd(tx, userId, householdId, planPantryAdd(existing, additions));
      const result = await tx.update(shoppingListItems).set({ transferredAt: sql`now()` })
        .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, transferredIds)));
      if (result.rowCount !== transferredIds.length) throw new PantryAccessError();
    }

    return { added: transferredIds.length, skipped: items.length - transferredIds.length, replayed: false };
  });
}
