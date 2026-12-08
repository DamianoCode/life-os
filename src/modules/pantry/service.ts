import { and, asc, eq, sql } from "drizzle-orm";
import type { AppTransaction } from "../../db/database";
import { pantryItems, pantryOperations } from "../../db/pantry-schema";
import { itemKey, tidy } from "../kitchen/merge";
import { asPantryUser, PantryAccessError, requirePantryMembership } from "./access";
import { planPantryAdd, type PantryAddPlan } from "./add";
import { planConsumption, planIncrease } from "./consumption";
import {
  adjustPantryProductSchema, pantryAddItemsSchema, pantryQuantitySchema, savePantryReviewSchema,
  updatePantryItemSchema,
  type AdjustPantryProductInput, type PantryAddInput, type SavePantryReviewInput, type UpdatePantryItemInput,
} from "./validation";

export { PantryAccessError } from "./access";

export function listPantryItems(userId: string, householdId: string) {
  return asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    return tx.select().from(pantryItems).where(eq(pantryItems.householdId, householdId))
      .orderBy(asc(pantryItems.name), sql`${pantryItems.expiresOn} asc nulls last`, asc(pantryItems.id));
  });
}

export type PantryItemRow = Awaited<ReturnType<typeof listPantryItems>>[number];

export class PantryNotFoundError extends Error {}

/** The row changed since the caller read it; `current` is what is stored now. */
export class PantryConflictError extends Error {
  constructor(readonly current: PantryItemRow) {
    super("Pantry item changed since it was read");
  }
}

export type PantryReviewConflict = {
  id: string;
  /** The stored row, or null when it was deleted in the meantime. */
  current: PantryItemRow | null;
};

/** Every write bumps the revision that optimistic concurrency compares. */
const touched = () => ({ revision: sql`${pantryItems.revision} + 1`, updatedAt: sql`now()` });

/** Serialises writers per household, also when the household has no rows yet to lock. */
async function lockHouseholdRows(tx: AppTransaction, householdId: string): Promise<PantryItemRow[]> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('pantry:' || ${householdId}::text, 0))`);
  return tx.select().from(pantryItems).where(eq(pantryItems.householdId, householdId))
    .orderBy(asc(pantryItems.createdAt), asc(pantryItems.id)).for("update");
}

/** Locks the household of a row the caller can see; invisible rows are indistinguishable from missing ones. */
async function lockHouseholdOfItem(tx: AppTransaction, itemId: string): Promise<PantryItemRow | undefined> {
  const [visible] = await tx.select({ householdId: pantryItems.householdId }).from(pantryItems)
    .where(eq(pantryItems.id, itemId));
  if (!visible) throw new PantryAccessError();
  const rows = await lockHouseholdRows(tx, visible.householdId);
  return rows.find((row) => row.id === itemId);
}

async function applyAdd(tx: AppTransaction, userId: string, householdId: string, plan: PantryAddPlan) {
  const updatedRows: PantryItemRow[] = [];
  for (const { id, quantity, expiresOn, location } of plan.updates) {
    const [updated] = await tx.update(pantryItems).set({
      quantity: pantryQuantitySchema.parse(quantity),
      ...(expiresOn !== undefined ? { expiresOn } : {}),
      ...(location ? { location } : {}),
      ...touched(),
    }).where(eq(pantryItems.id, id)).returning();
    if (!updated) throw new PantryAccessError();
    updatedRows.push(updated);
  }
  if (plan.inserts.length > 0) {
    await tx.insert(pantryItems).values(plan.inserts.map((item) => ({
      ...item, quantity: pantryQuantitySchema.parse(item.quantity), householdId, addedByUserId: userId,
    })));
  }
  return updatedRows;
}

export function addPantryItems(userId: string, householdId: string, items: PantryAddInput[]): Promise<void> {
  return asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    const incoming = pantryAddItemsSchema.parse(items);
    const existing = await lockHouseholdRows(tx, householdId);
    await applyAdd(tx, userId, householdId, planPantryAdd(existing, incoming));
  });
}

export function adjustPantryProduct(
  userId: string, householdId: string, input: AdjustPantryProductInput,
): Promise<{ total: number; shortfall: number }> {
  return asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    const { name, unit, delta } = adjustPantryProductSchema.parse(input);
    const key = itemKey(name, unit);
    const rows = await lockHouseholdRows(tx, householdId);
    const batches = rows.filter((row) => itemKey(row.name, row.unit) === key);
    if (batches.length === 0) throw new PantryNotFoundError();
    const stock = tidy(batches.reduce((sum, batch) => sum + batch.quantity, 0));

    if (delta < 0) {
      const plan = planConsumption(batches, -delta);
      for (const { id, quantity } of plan.updates) {
        await tx.update(pantryItems).set({
          quantity,
          // An emptied product keeps one placeholder row, which no longer expires.
          ...(quantity === 0 ? { expiresOn: null } : {}),
          ...touched(),
        }).where(eq(pantryItems.id, id));
      }
      for (const id of plan.deletes) await tx.delete(pantryItems).where(eq(pantryItems.id, id));
      return { total: tidy(stock - plan.consumed), shortfall: plan.shortfall };
    }

    const target = planIncrease(batches, delta);
    if (!target) throw new PantryNotFoundError();
    const revived = batches.find((batch) => batch.id === target.id)?.quantity === 0;
    await tx.update(pantryItems).set({
      quantity: pantryQuantitySchema.parse(target.quantity),
      ...(revived ? { expiresOn: null } : {}),
      ...touched(),
    }).where(eq(pantryItems.id, target.id));
    return { total: tidy(stock + delta), shortfall: 0 };
  });
}

export function updatePantryItem(
  userId: string, itemId: string, input: UpdatePantryItemInput,
): Promise<{ revision: number }> {
  return asPantryUser(userId, async (tx) => {
    const { expectedRevision, quantity, location, expiresOn } = updatePantryItemSchema.parse(input);
    const current = await lockHouseholdOfItem(tx, itemId);
    if (!current) throw new PantryAccessError();
    if (current.revision !== expectedRevision) throw new PantryConflictError(current);

    const [updated] = await tx.update(pantryItems).set({
      quantity, location, expiresOn: quantity === 0 ? null : expiresOn, ...touched(),
    }).where(eq(pantryItems.id, itemId)).returning({ revision: pantryItems.revision });
    if (!updated) throw new PantryAccessError();
    return { revision: updated.revision };
  });
}

export function deletePantryItem(userId: string, itemId: string): Promise<void> {
  return asPantryUser(userId, async (tx) => {
    if (!(await lockHouseholdOfItem(tx, itemId))) throw new PantryAccessError();
    const [deleted] = await tx.delete(pantryItems).where(eq(pantryItems.id, itemId))
      .returning({ id: pantryItems.id });
    if (!deleted) throw new PantryAccessError();
  });
}

export function savePantryReview(
  userId: string, householdId: string, input: SavePantryReviewInput,
): Promise<{ saved: number; conflicts: PantryReviewConflict[]; replayed: boolean }> {
  return asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    const { requestKey, changes, additions } = savePantryReviewSchema.parse(input);
    const rows = await lockHouseholdRows(tx, householdId);
    const [claimed] = await tx.insert(pantryOperations)
      .values({ requestKey, householdId, kind: "review", createdByUserId: userId })
      .onConflictDoNothing({ target: pantryOperations.requestKey })
      .returning({ requestKey: pantryOperations.requestKey });
    if (!claimed) {
      const [existing] = await tx.select({ requestKey: pantryOperations.requestKey }).from(pantryOperations)
        .where(and(eq(pantryOperations.requestKey, requestKey), eq(pantryOperations.householdId, householdId)));
      if (!existing) throw new PantryAccessError();
      return { saved: 0, conflicts: [], replayed: true };
    }

    const byId = new Map(rows.map((row) => [row.id, row]));

    const conflicts: PantryReviewConflict[] = [];
    let saved = 0;
    for (const { id, quantity, expectedRevision } of changes) {
      const current = byId.get(id);
      if (!current || current.revision !== expectedRevision) {
        conflicts.push({ id, current: current ?? null });
        continue;
      }
      await tx.update(pantryItems).set({ quantity, ...(quantity === 0 ? { expiresOn: null } : {}), ...touched() })
        .where(and(eq(pantryItems.id, id), eq(pantryItems.householdId, householdId)));
      saved += 1;
    }

    if (additions.length > 0) {
      const afterChanges = await tx.select().from(pantryItems).where(eq(pantryItems.householdId, householdId))
        .orderBy(asc(pantryItems.createdAt), asc(pantryItems.id));
      const updatedRows = await applyAdd(tx, userId, householdId, planPantryAdd(afterChanges, additions));
      const addedTo = new Map(updatedRows.map((row) => [row.id, row]));
      // A valid addition can update a batch whose quantity edit conflicted.
      for (const conflict of conflicts) conflict.current = addedTo.get(conflict.id) ?? conflict.current;
      saved += additions.length;
    }
    return { saved, conflicts, replayed: false };
  });
}
