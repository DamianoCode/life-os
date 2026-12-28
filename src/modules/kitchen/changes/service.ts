import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { ZodError } from "zod";
import type { AppTransaction } from "../../../db/database";
import { shoppingListChanges, shoppingListItems } from "../../../db/kitchen-schema";
import { asKitchenUser, requireKitchenMembership } from "../access";
import { itemKey } from "../merge";
import { checkedColumns, lockShoppingList, mergeShoppingItemsInTx, nextVersion } from "../shopping";
import { decideCheck, decideUndo } from "./decide";
import type { AddChange, AddedRow, ChangedItem, ChangeResult, CheckChange, ConflictReason, SentChange } from "./protocol";
import type { ParsedChange } from "./input";

const columns = {
  id: shoppingListItems.id,
  name: shoppingListItems.name,
  quantity: shoppingListItems.quantity,
  unit: shoppingListItems.unit,
  aisle: shoppingListItems.aisle,
  checked: shoppingListItems.checked,
  checkedAt: shoppingListItems.checkedAt,
  updatedAt: shoppingListItems.updatedAt,
  expenseId: shoppingListItems.expenseId,
  transferredAt: shoppingListItems.transferredAt,
};
type Row = Pick<typeof shoppingListItems.$inferSelect, keyof typeof columns>;
/** What is kept of a saved change: the row it went to and whether it made that row. */
type SavedChange = { itemId: string | null; inserted: boolean };

/** How long the keys of saved changes are kept; the database's cleanup policy has the same number. */
export const changeKeyDays = 90;
/** A change sent again when its key may be gone is refused a day early: the phone's clock is not ours. */
const resendMaxMs = (changeKeyDays - 1) * 24 * 60 * 60 * 1000;

const changedItem = ({ checked, checkedAt, updatedAt, expenseId, transferredAt }: Row): ChangedItem => ({
  checked, checkedAt: checkedAt?.toISOString() ?? null, updatedAt: updatedAt.toISOString(), expenseId, transferred: transferredAt !== null,
});
const addedRow = ({ id, name, quantity, unit, aisle }: Row): AddedRow => ({ id, name, quantity, unit, aisle });

/**
 * Applies a batch from a phone's queue in one transaction, with one answer per change, in order. The list lock keeps
 * settling, clearing, moving to the pantry and other batches out, and each row is locked for edits, so every decision
 * (`decide.ts`) holds until the commit.
 *
 * Each saved change leaves its key (`shopping_list_changes`) in the same transaction. A change with a key was saved
 * before: it only gets its answer again. An item of another household looks exactly like a removed one.
 */
export function applyShoppingChanges(userId: string, householdId: string, changes: readonly ParsedChange[]): Promise<ChangeResult[]> {
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    await lockShoppingList(tx, householdId);
    await tx.delete(shoppingListChanges).where(and(
      eq(shoppingListChanges.householdId, householdId),
      lt(shoppingListChanges.createdAt, sql`now() - make_interval(days => ${changeKeyDays})`),
    ));
    const batch = new Batch(tx, userId, householdId);
    await batch.readKeys(changes.flatMap(({ change }) => !change ? [] : change.kind === "check" ? [change.id, change.itemId] : [change.id]));
    const results: ChangeResult[] = [];
    for (const { id, change } of changes) results.push(change ? await batch.apply(change) : { id, status: "invalid" });
    return results;
  });
}

class Batch {
  private readonly keys = new Map<string, SavedChange>();

  constructor(private readonly tx: AppTransaction, private readonly userId: string, private readonly householdId: string) {}

  async readKeys(ids: string[]) {
    if (ids.length === 0) return;
    const rows = await this.tx.select({
      id: shoppingListChanges.changeId, itemId: shoppingListChanges.itemId, inserted: shoppingListChanges.inserted,
    }).from(shoppingListChanges)
      .where(and(eq(shoppingListChanges.householdId, this.householdId), inArray(shoppingListChanges.changeId, [...new Set(ids)])));
    for (const { id, itemId, inserted } of rows) this.keys.set(id, { itemId, inserted });
  }

  apply(change: SentChange): ChangeResult | Promise<ChangeResult> {
    if (change.resent && !this.keys.has(change.id) && change.at !== undefined && change.at < Date.now() - resendMaxMs) {
      return { id: change.id, status: "conflict", reason: "expired" };
    }
    return change.kind === "check" ? this.check(change) : change.removed ? this.undo(change) : this.add(change);
  }

  private async check(change: CheckChange): Promise<ChangeResult> {
    // The phone names a row it has not seen yet by the change that added it.
    const itemId = this.keys.get(change.itemId)?.itemId ?? change.itemId;
    const row = await this.row(itemId);
    const answer = (saved?: Row) => ({ ...this.saved(change.id, saved), ...(itemId === change.itemId ? {} : { itemId }) });
    if (this.keys.has(change.id)) return answer(row);
    const decision = decideCheck(change, row);
    if (decision !== "apply" && decision !== "already") return this.conflict(change.id, decision, row);
    await this.keep(change.id, { itemId, inserted: false });
    return answer(decision === "already" ? row : await this.update(itemId, checkedColumns(change.checked)));
  }

  private async add(change: AddChange): Promise<ChangeResult> {
    const { id, name, quantity, unit } = change;
    let key = this.keys.get(id);
    if (!key) {
      try {
        key = (await mergeShoppingItemsInTx(this.tx, this.userId, this.householdId, [{ name, quantity, unit }])).get(itemKey(name, unit));
      } catch (error) {
        // The merge checks the summed quantity before it writes anything.
        if (error instanceof ZodError) return this.conflict(id, "quantity");
        throw error;
      }
      if (!key) throw new Error("Added shopping item has no row");
      await this.keep(id, key);
    }
    const row = key.itemId ? await this.row(key.itemId) : undefined;
    return { ...this.saved(id, row), ...(row ? { row: addedRow(row) } : {}) };
  }

  /** Takes an addition back. Its key stays, without a row, so its first request arriving late adds nothing. */
  private async undo(change: AddChange): Promise<ChangeResult> {
    const key = this.keys.get(change.id);
    if (!key) {
      await this.keep(change.id, { itemId: null, inserted: false });
      return this.saved(change.id);
    }
    const row = key.itemId ? await this.row(key.itemId) : undefined;
    const decision = row && decideUndo(change, key.inserted, row);
    if (decision === "changed") return this.conflict(change.id, decision, row);
    if (decision === "delete") await this.tx.delete(shoppingListItems).where(this.isRow(row!.id));
    else if (decision) await this.update(row!.id, { ...decision, updatedAt: nextVersion });
    await this.tx.update(shoppingListChanges).set({ itemId: null })
      .where(and(eq(shoppingListChanges.householdId, this.householdId), eq(shoppingListChanges.changeId, change.id)));
    this.keys.set(change.id, { itemId: null, inserted: key.inserted });
    return this.saved(change.id);
  }

  private isRow(id: string) {
    return and(eq(shoppingListItems.householdId, this.householdId), eq(shoppingListItems.id, id));
  }

  private async row(id: string): Promise<Row | undefined> {
    return (await this.tx.select(columns).from(shoppingListItems).where(this.isRow(id)).for("update"))[0];
  }

  private async update(id: string, values: Parameters<ReturnType<AppTransaction["update"]>["set"]>[0]): Promise<Row> {
    const [row] = await this.tx.update(shoppingListItems).set(values).where(this.isRow(id)).returning(columns);
    // The row is locked, so this only fails on a bug; throwing rolls the batch back.
    if (!row) throw new Error("Shopping item gone under its lock");
    return row;
  }

  private async keep(changeId: string, saved: SavedChange) {
    await this.tx.insert(shoppingListChanges).values({ householdId: this.householdId, changeId, userId: this.userId, ...saved });
    this.keys.set(changeId, saved);
  }

  private saved(id: string, row?: Row): Extract<ChangeResult, { status: "saved" }> {
    return { id, status: "saved", ...(row ? { item: changedItem(row) } : {}) };
  }

  private conflict(id: string, reason: ConflictReason, row?: Row): ChangeResult {
    return { id, status: "conflict", reason, ...(reason === "renamed" && row ? { name: row.name } : {}), ...(row ? { item: changedItem(row) } : {}) };
  }
}
