import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { PgTransactionConfig } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { requiredEnv } from "../lib/env";
import "./private-errors";
import { namedRowLimit } from "./row-limit";

export const appPool = new Pool({ connectionString: requiredEnv("APP_DATABASE_URL"), max: 5 });
// An idle connection cut by the database (its restart) is replaced by the next query. Without a listener the event would end the process.
appPool.on("error", () => {});
export const db = drizzle(appPool);

export type AppTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Everything the application reads and writes goes through here: one transaction, as this person (row-level security). */
export function asUser<T>(userId: string, operation: (tx: AppTransaction) => Promise<T>, config?: PgTransactionConfig) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('life_os.user_id', ${userId}, true)`);
    return operation(tx);
  }, config).catch((error: unknown) => { throw namedRowLimit(error); });
}
