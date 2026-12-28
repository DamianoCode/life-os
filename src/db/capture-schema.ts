import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

/** The kinds saved with a key here. Shopping has its own keys (`shopping_list_changes`). */
export const captureKeyKinds = ["task", "event", "expense", "pantry"] as const;

/**
 * Keys of entries saved from "Dodaj cokolwiek", written in the same transaction as the entry, so a request sent again
 * after a lost answer saves nothing twice. `content_hash` (SHA-256, hex) tells a repeated entry from one corrected after
 * its first try had been saved. Private to the person; kept 90 days.
 */
export const captureKeys = pgTable("capture_keys", {
  userId: text("user_id").notNull().references(() => user.id),
  entryId: uuid("entry_id").notNull(),
  kind: text("kind", { enum: captureKeyKinds }).notNull(),
  contentHash: text("content_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ name: "capture_keys_pk", columns: [table.userId, table.entryId] }),
  index("capture_keys_age_idx").on(table.userId, table.createdAt),
  check("capture_key_kind", sql`${table.kind} IN ('task', 'event', 'expense', 'pantry')`),
  check("capture_key_content_hash", sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
]);
