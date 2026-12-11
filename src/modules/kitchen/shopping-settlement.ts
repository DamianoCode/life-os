import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { shoppingListItems } from "../../db/kitchen-schema";
import { purchaseExpenseId, readExpenseLabels, recordExpenseInTx, type ExpenseCommand, type ExpenseResult } from "../budget/expenses";
import { asKitchenUser, requireKitchenMembership } from "./access";
import { settlementConflict, settlementMaxItems, type SettlementChoice, type SettlementConflict } from "./settlement";
import { isSettled, lockShoppingList } from "./shopping";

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
 * - A chosen item that someone deleted, un-ticked, ticked again (a new purchase: other tick time) or settled in the
 *   meantime stops the save before anything is written (`items_changed`). Any other expense answer also leaves the
 *   items as they were.
 * - An item whose expense was cancelled in the budget counts as unsettled: the new expense takes its link over.
 */
export function settleShoppingExpense(
  userId: string, expense: ExpenseCommand, chosen: readonly SettlementChoice[],
): Promise<SettlementOutcome> {
  const { householdId, requestKey } = expense;
  const choices = [...new Map(chosen.map((choice) => [choice.id, choice])).values()];
  const itemIds = choices.map(({ id }) => id);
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
      checkedAt: shoppingListItems.checkedAt,
      expenseId: shoppingListItems.expenseId,
    }).from(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, itemIds)))
      .for("update");
    // A cancellation is final, so reading it here (rows locked, list locked) cannot go stale before the update.
    const labels = await readExpenseLabels(tx, householdId, rows.flatMap(({ expenseId }) => expenseId ? [expenseId] : []));
    const conflict = settlementConflict(choices, rows.map((row) => ({ ...row, settled: isSettled(row.expenseId, labels) })));
    if (conflict) return { status: "items_changed", ...conflict };
    const cancelled = [...labels].flatMap(([id, label]) => label.cancelled ? [id] : []);

    const result = await recordExpenseInTx(tx, expense);
    if (result !== "saved") return { status: "expense", result };
    const expenseId = await purchaseExpenseId(tx, householdId, requestKey);
    if (!expenseId) throw new Error("Missing the expense of a saved purchase");

    const linked = await tx.update(shoppingListItems).set({ expenseId, updatedAt: sql`now()` }).where(and(
      eq(shoppingListItems.householdId, householdId),
      inArray(shoppingListItems.id, itemIds),
      eq(shoppingListItems.checked, true),
      cancelled.length > 0
        ? or(isNull(shoppingListItems.expenseId), inArray(shoppingListItems.expenseId, cancelled))
        : isNull(shoppingListItems.expenseId),
    )).returning({ id: shoppingListItems.id });
    // The rows are locked above, so this only fails on a bug; throwing rolls the expense back with it.
    if (linked.length !== itemIds.length) throw new Error("Shopping items changed under the list lock");
    return { status: "saved", settledCount: linked.length, replayed: false };
  });
}
