import { DrizzleQueryError, sql } from "drizzle-orm";
import { DatabaseError } from "pg";
import { asUser, type AppTransaction } from "../../db/database";

export class KitchenAccessError extends Error {}

export async function requireKitchenMembership(tx: AppTransaction, householdId: string): Promise<void> {
  const { rows } = await tx.execute<{ allowed: boolean }>(sql`
    select public.is_household_member(${householdId}) as allowed
  `);
  if (!rows[0]?.allowed) throw new KitchenAccessError();
}

export function asKitchenUser<T>(userId: string, operation: (tx: AppTransaction) => Promise<T>): Promise<T> {
  return asUser(userId, operation).catch((error: unknown) => {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    if (cause instanceof DatabaseError && cause.code === "42501") throw new KitchenAccessError();
    throw error;
  });
}
