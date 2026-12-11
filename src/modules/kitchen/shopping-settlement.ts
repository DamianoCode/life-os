import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { shoppingListItems } from "../../db/kitchen-schema";
import { purchaseExpenseId, recordExpenseInTx, type ExpenseCommand, type ExpenseResult } from "../budget/expenses";
import { asKitchenUser, requireKitchenMembership } from "./access";
import { settlementConflict, settlementMaxItems, type SettlementConflict } from "./settlement";
import { lockShoppingList } from "./shopping";

export type SettlementOutcome =
  | { status: "saved"; settledCount: number; replayed: boolean }
  | ({ status: "items_changed" } & SettlementConflict)
  | { status: "expense"; result: Exclude<ExpenseResult, "saved"> };

/**
 * "Zapisz wydatek" on the shopping list: one transaction records the expense (the budget's own
 * `record_household_expense`, with all its rules) and links the chosen bought items to it.
 *
 * - Under the shopping list lock, so a concurrent save, clear or retry waits for this one.
 * - A retry with the same key finds the expense the first attempt created and changes nothing: no second expense,
 *   no other links. The expense function still answers it, so a reused key with other data is a `conflict`.
 * - A chosen item that someone deleted, un-ticked or settled in the meantime stops the save before anything is
 *   written (`items_changed`). Any other expense answer also leaves the items as they were.
 */
export function settleShoppingExpense(userId: string, expense: ExpenseCommand, chosen: readonly string[]): Promise<SettlementOutcome> {
  const { householdId, requestKey } = expense;
  const itemIds = [...new Set(chosen)];
  return asKitchenUser(userId, async (tx) => {
    if (itemIds.length === 0 || itemIds.length > settlementMaxItems) throw new RangeError("Invalid shopping settlement selection");
    await requireKitchenMembership(tx, householdId);
    await lockShoppingList(tx, householdId);

    const earlier = await purchaseExpenseId(tx, householdId, requestKey);
    if (earlier) {
      const result = await recordExpenseInTx(tx, expense);
      if (result !== "saved") return { status: "expense", result };
      const [{ settled }] = await tx.select({ settled: count() }).from(shoppingListItems)
        .where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.expenseId, earlier)));
      return { status: "saved", settledCount: settled, replayed: true };
    }

    const rows = await tx.select({
      id: shoppingListItems.id,
      name: shoppingListItems.name,
      checked: shoppingListItems.checked,
      expenseId: shoppingListItems.expenseId,
    }).from(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, itemIds)))
      .for("update");
    const conflict = settlementConflict(itemIds, rows);
    if (conflict) return { status: "items_changed", ...conflict };

    const result = await recordExpenseInTx(tx, expense);
    if (result !== "saved") return { status: "expense", result };
    const expenseId = await purchaseExpenseId(tx, householdId, requestKey);
    if (!expenseId) throw new Error("Missing the expense of a saved purchase");

    const linked = await tx.update(shoppingListItems).set({ expenseId, updatedAt: sql`now()` }).where(and(
      eq(shoppingListItems.householdId, householdId),
      inArray(shoppingListItems.id, itemIds),
      eq(shoppingListItems.checked, true),
      isNull(shoppingListItems.expenseId),
    )).returning({ id: shoppingListItems.id });
    // The rows are locked above, so this only fails on a bug; throwing rolls the expense back with it.
    if (linked.length !== itemIds.length) throw new Error("Shopping items changed under the list lock");
    return { status: "saved", settledCount: linked.length, replayed: false };
  });
}
