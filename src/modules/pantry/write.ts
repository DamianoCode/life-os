import { and, asc, eq, sql } from "drizzle-orm";
import type { AppTransaction } from "../../db/database";
import { pantryItems, pantryOperations } from "../../db/pantry-schema";
import { PantryAccessError } from "./access";
import type { PantryAddPlan } from "./add";
import { pantryQuantitySchema } from "./validation";

/** Every write bumps the revision that optimistic concurrency compares. */
export const touched = () => ({ revision: sql`${pantryItems.revision} + 1`, updatedAt: sql`now()` });

/** Serialises writers per household, also when the household has no rows yet to lock. */
export function lockPantry(tx: AppTransaction, householdId: string) {
  return tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('pantry:' || ${householdId}::text, 0))`);
}

export function lockPantryRows(tx: AppTransaction, householdId: string) {
  return tx.select().from(pantryItems).where(eq(pantryItems.householdId, householdId))
    .orderBy(asc(pantryItems.createdAt), asc(pantryItems.id)).for("update");
}

export async function claimPantryOperation(
  tx: AppTransaction, userId: string, householdId: string, requestKey: string, kind: "review" | "transfer",
): Promise<boolean> {
  const [claimed] = await tx.insert(pantryOperations)
    .values({ requestKey, householdId, kind, createdByUserId: userId })
    .onConflictDoNothing({ target: pantryOperations.requestKey })
    .returning({ requestKey: pantryOperations.requestKey });
  if (claimed) return true;

  const [existing] = await tx.select({ requestKey: pantryOperations.requestKey }).from(pantryOperations)
    .where(and(eq(pantryOperations.requestKey, requestKey), eq(pantryOperations.householdId, householdId)));
  if (!existing) throw new PantryAccessError();
  return false;
}

export async function applyAdd(tx: AppTransaction, userId: string, householdId: string, plan: PantryAddPlan) {
  const updatedRows: (typeof pantryItems.$inferSelect)[] = [];
  for (const { id, quantity, expiresOn, location, packageQuantity, packageUnit } of plan.updates) {
    const [updated] = await tx.update(pantryItems).set({
      quantity: pantryQuantitySchema.parse(quantity),
      ...(expiresOn !== undefined ? { expiresOn } : {}),
      ...(location ? { location } : {}),
      // Both or neither: `planPantryAdd` gives them together. Drizzle leaves out what is undefined.
      packageQuantity, packageUnit,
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
