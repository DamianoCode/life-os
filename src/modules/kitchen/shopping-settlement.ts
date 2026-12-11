import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { shoppingListItems } from "../../db/kitchen-schema";
import { purchaseExpenseId, readExpenseLabels, recordExpenseInTx, type ExpenseCommand, type ExpenseResult } from "../budget/expenses";
import { asKitchenUser, requireKitchenMembership } from "./access";
import { guessAisle } from "./aisles";
import {
  settlementConflict, settlementMaxItems, type AddedItem, type SettlementChoice, type SettlementConflict, type ToBuyChoice,
} from "./settlement";
import { isSettled, lockShoppingList } from "./shopping";
import { shoppingItemInputSchema } from "./validation";

export type SettlementOutcome =
  | { status: "saved"; settledCount: number; replayed: boolean }
  | ({ status: "items_changed" } & SettlementConflict)
  | { status: "expense"; result: Exclude<ExpenseResult, "saved"> };

/** What a receipt adds to a settlement ("Z paragonu"): items to buy to tick off and lines to add as bought. */
export type ReceiptSettlement = { toBuy: readonly ToBuyChoice[]; added: readonly AddedItem[] };

const noReceipt: ReceiptSettlement = { toBuy: [], added: [] };
const addedSchema = shoppingItemInputSchema.omit({ aisle: true });

/**
 * "Zapisz wydatek" on the shopping list: one transaction records the expense (the budget's own
 * `record_household_expense`, with all its rules) and links the chosen bought items to it. From the "Z paragonu" sheet
 * (`receipt`) the same transaction also ticks off the chosen items to buy and adds the chosen receipt lines that are not
 * on the list, all bought and linked to the expense.
 *
 * - Under the shopping list lock, so a concurrent save, clear or retry waits for this one.
 * - A retry with the same key finds the expense the first attempt created and changes nothing: no second expense,
 *   no other links, no second tick and no added line twice. The expense function still answers it, so a reused key
 *   with other data is a `conflict`.
 * - A chosen item that someone deleted, un-ticked, ticked again (a new purchase: other tick time) or settled in the
 *   meantime stops the save before anything is written (`items_changed`), and so does an item to buy that someone
 *   deleted, ticked off or edited (other `updated_at`). Any other expense answer also leaves the list as it was.
 * - An item whose expense was cancelled in the budget counts as unsettled: the new expense takes its link over.
 */
export function settleShoppingExpense(
  userId: string, expense: ExpenseCommand, chosen: readonly SettlementChoice[], receipt: ReceiptSettlement = noReceipt,
): Promise<SettlementOutcome> {
  const { householdId, requestKey } = expense;
  const choices = [...new Map(chosen.map((choice) => [choice.id, choice])).values()];
  const toBuy = [...new Map(receipt.toBuy.map((choice) => [choice.id, choice])).values()];
  const itemIds = choices.map(({ id }) => id);
  const toBuyIds = toBuy.map(({ id }) => id);
  const total = itemIds.length + toBuyIds.length + receipt.added.length;
  return asKitchenUser(userId, async (tx) => {
    // Names come from the browser (the person may correct them): checked as any list name, before anything is written.
    const added = receipt.added.map((item) => addedSchema.parse(item));
    if (total === 0 || total > settlementMaxItems || toBuyIds.some((id) => itemIds.includes(id))) {
      throw new RangeError("Invalid shopping settlement selection");
    }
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

    const rows = itemIds.length === 0 ? [] : await tx.select({
      id: shoppingListItems.id,
      name: shoppingListItems.name,
      checked: shoppingListItems.checked,
      checkedAt: shoppingListItems.checkedAt,
      expenseId: shoppingListItems.expenseId,
    }).from(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, itemIds)))
      .for("update");
    const toBuyRows = toBuyIds.length === 0 ? [] : await tx.select({
      id: shoppingListItems.id,
      name: shoppingListItems.name,
      checked: shoppingListItems.checked,
      updatedAt: shoppingListItems.updatedAt,
    }).from(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, toBuyIds)))
      .for("update");
    // A cancellation is final, so reading it here (rows locked, list locked) cannot go stale before the update.
    const labels = await readExpenseLabels(tx, householdId, rows.flatMap(({ expenseId }) => expenseId ? [expenseId] : []));
    const conflict = settlementConflict(choices, rows.map((row) => ({ ...row, settled: isSettled(row.expenseId, labels) })), toBuy, toBuyRows);
    if (conflict) return { status: "items_changed", ...conflict };
    const cancelled = [...labels].flatMap(([id, label]) => label.cancelled ? [id] : []);

    // Nothing is written before this answer: any answer other than `saved` commits an unchanged list.
    const result = await recordExpenseInTx(tx, expense);
    if (result !== "saved") return { status: "expense", result };
    const expenseId = await purchaseExpenseId(tx, householdId, requestKey);
    if (!expenseId) throw new Error("Missing the expense of a saved purchase");

    const linked = itemIds.length === 0 ? [] : await tx.update(shoppingListItems).set({ expenseId, updatedAt: sql`now()` }).where(and(
      eq(shoppingListItems.householdId, householdId),
      inArray(shoppingListItems.id, itemIds),
      eq(shoppingListItems.checked, true),
      cancelled.length > 0
        ? or(isNull(shoppingListItems.expenseId), inArray(shoppingListItems.expenseId, cancelled))
        : isNull(shoppingListItems.expenseId),
    )).returning({ id: shoppingListItems.id });
    const ticked = toBuyIds.length === 0 ? [] : await tx.update(shoppingListItems)
      .set({ checked: true, checkedAt: sql`now()`, expenseId, updatedAt: sql`now()` })
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, toBuyIds), eq(shoppingListItems.checked, false)))
      .returning({ id: shoppingListItems.id });
    const inserted = added.length === 0 ? [] : await tx.insert(shoppingListItems).values(added.map((item) => ({
      ...item,
      aisle: guessAisle(item.name),
      householdId,
      addedByUserId: userId,
      checked: true,
      checkedAt: sql`now()`,
      expenseId,
    }))).returning({ id: shoppingListItems.id });
    // The rows are locked above, so this only fails on a bug; throwing rolls the expense back with it.
    if (linked.length !== itemIds.length || ticked.length !== toBuyIds.length) throw new Error("Shopping items changed under the list lock");
    return { status: "saved", settledCount: linked.length + ticked.length + inserted.length, replayed: false };
  });
}
