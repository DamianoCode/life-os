import { and, asc, eq, inArray } from "drizzle-orm";
import { shoppingListItems } from "../../../db/kitchen-schema";
import { asKitchenUser, requireKitchenMembership } from "../access";
import { checkedColumns, lockShoppingList } from "../shopping";
import { decideCheck } from "./decide";
import type { ChangedItem, ChangeResult } from "./protocol";
import type { ParsedChange } from "./input";

const columns = {
  id: shoppingListItems.id,
  name: shoppingListItems.name,
  checked: shoppingListItems.checked,
  checkedAt: shoppingListItems.checkedAt,
  updatedAt: shoppingListItems.updatedAt,
  expenseId: shoppingListItems.expenseId,
  transferredAt: shoppingListItems.transferredAt,
};
type Row = Pick<typeof shoppingListItems.$inferSelect, keyof typeof columns>;

const changedItem = ({ checked, checkedAt, updatedAt, expenseId, transferredAt }: Row): ChangedItem => ({
  checked, checkedAt: checkedAt?.toISOString() ?? null, updatedAt: updatedAt.toISOString(), expenseId, transferred: transferredAt !== null,
});

/**
 * Applies a batch from a phone's queue in one transaction, with one answer per change, in order. The list lock keeps
 * settling, clearing and moving to the pantry out, and the rows are locked for edits, so each decision (`decideCheck`)
 * holds until the commit. An item of another household looks exactly like a removed one.
 */
export function applyShoppingChanges(userId: string, householdId: string, changes: readonly ParsedChange[]): Promise<ChangeResult[]> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    await lockShoppingList(tx, householdId);
    const itemIds = [...new Set(changes.flatMap(({ change }) => change ? [change.itemId] : []))];
    const rows: Row[] = itemIds.length === 0 ? [] : await tx.select(columns).from(shoppingListItems)
      .where(and(eq(shoppingListItems.householdId, householdId), inArray(shoppingListItems.id, itemIds)))
      .orderBy(asc(shoppingListItems.id)).for("update");
    const byId = new Map(rows.map((row) => [row.id, row]));

    const results: ChangeResult[] = [];
    for (const { id, change } of changes) {
      if (!change) {
        results.push({ id, status: "invalid" });
        continue;
      }
      let row = byId.get(change.itemId);
      const decision = decideCheck(change, row);
      if (decision === "apply") {
        [row] = await tx.update(shoppingListItems).set(checkedColumns(change.checked))
          .where(and(eq(shoppingListItems.householdId, householdId), eq(shoppingListItems.id, change.itemId))).returning(columns);
        // The row is locked above, so this only fails on a bug; throwing rolls the batch back.
        if (!row) throw new Error("Shopping item gone under its lock");
        byId.set(row.id, row);
      }
      if (row && (decision === "apply" || decision === "already")) {
        results.push({ id, status: "saved", item: changedItem(row) });
      } else if (decision !== "apply" && decision !== "already") {
        results.push({
          id, status: "conflict", reason: decision,
          ...(decision === "renamed" && row ? { name: row.name } : {}),
          ...(row ? { item: changedItem(row) } : {}),
        });
      }
    }
    return results;
  });
}
