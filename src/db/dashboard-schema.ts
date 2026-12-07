import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export const dashboardLayouts = pgTable("dashboard_layouts", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  widgets: jsonb("widgets").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("dashboard_layout_widgets_array", sql`case
    when jsonb_typeof(${table.widgets}) = 'array' then jsonb_array_length(${table.widgets}) <= 32
    else false
  end`),
]);
