import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, smallint, text, time, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { session, user } from "./auth-schema";

/**
 * A browser that gets a person's notifications (Web Push). It belongs to the session it was turned on in, so whatever ends
 * the session (signing out, "Wyloguj" on another device, a new password) deletes it: ON DELETE CASCADE. One per session and
 * one per browser address. Design: docs/rozwoj.md, "Powiadomienia".
 */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull().unique("push_subscriptions_session_unique").references(() => session.id, { onDelete: "cascade" }),
  /** The push service's address of this browser. Whoever knows it with the keys can send to it. */
  endpoint: text("endpoint").notNull().unique("push_subscriptions_endpoint_unique"),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  /** The last time the browser confirmed it; over the limit the longest unseen one goes. */
  seenAt: timestamp("seen_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("push_subscriptions_user_idx").on(table.userId),
  check("push_subscription_endpoint", sql`${table.endpoint} ~ '^https://' AND char_length(${table.endpoint}) <= 1000`),
  check("push_subscription_keys", sql`${table.p256dh} ~ '^[A-Za-z0-9_-]{87}$' AND ${table.auth} ~ '^[A-Za-z0-9_-]{22}$'`),
]);

/** What a person wants to get. No row means the defaults (`defaultSettings`). */
export const notificationSettings = pgTable("notification_settings", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  /** Kinds turned off. A list, so a new kind needs no column and is on for everyone. */
  mutedKinds: text("muted_kinds").array().default(sql`'{}'::text[]`).notNull(),
  digestTime: time("digest_time").default("07:30").notNull(),
  /** When the digest was last turned on or moved: a time already past by then does not count for that day. */
  digestSetAt: timestamp("digest_set_at", { withTimezone: true }).defaultNow().notNull(),
  /** When "Przegląd tygodnia" invites: ISO weekday (1 = Monday) and time; the timestamp as for the digest. */
  reviewWeekday: smallint("review_weekday").default(7).notNull(),
  reviewTime: time("review_time").default("18:00").notNull(),
  reviewSetAt: timestamp("review_set_at", { withTimezone: true }).defaultNow().notNull(),
  /** Both or neither (no quiet hours). `quietFrom` later than `quietTo` goes through midnight. */
  quietFrom: time("quiet_from").default("22:00"),
  quietTo: time("quiet_to").default("07:00"),
  hideContent: boolean("hide_content").default(false).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("notification_settings_review_weekday", sql`${table.reviewWeekday} BETWEEN 1 AND 7`),
  check("notification_settings_quiet", sql`(${table.quietFrom} IS NULL) = (${table.quietTo} IS NULL)`),
]);

export const deliveryStatuses = ["pending", "sent", "dropped"] as const;

/**
 * One notification for one browser: the queue and the memory of what went out. `key` names the notification
 * (`<kind>:…`), so planning it again, also by a second process, changes nothing. No content: that is read as the person
 * right before sending. A claimed row is a pending one with `next_attempt_at` moved ahead (a lease).
 */
export const pushDeliveries = pgTable("push_deliveries", {
  id: uuid("id").defaultRandom().primaryKey(),
  subscriptionId: uuid("subscription_id").notNull().references(() => pushSubscriptions.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  status: text("status", { enum: deliveryStatuses }).default("pending").notNull(),
  attempts: smallint("attempts").default(0).notNull(),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
  /** Too late to make sense after this. */
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("push_deliveries_key_unique").on(table.subscriptionId, table.key),
  index("push_deliveries_pending_idx").on(table.userId, table.nextAttemptAt).where(sql`${table.status} = 'pending'`),
  index("push_deliveries_age_idx").on(table.userId, table.createdAt),
  check("push_delivery_status", sql`${table.status} IN ('pending', 'sent', 'dropped')`),
  check("push_delivery_key_length", sql`char_length(${table.key}) BETWEEN 3 AND 200`),
]);
