import { eq, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { notificationSettings } from "../../db/notification-schema";
import { defaultSettings, knownKinds, type NotificationSettings, type SettingsInput } from "./settings-form";

const hhmm = (time: string) => time.slice(0, 5);

export async function readSettings(tx: AppTransaction, userId: string): Promise<NotificationSettings> {
  const [row] = await tx.select().from(notificationSettings).where(eq(notificationSettings.userId, userId));
  if (!row) return defaultSettings;
  return {
    muted: row.mutedKinds, digestTime: hhmm(row.digestTime), digestSetAt: row.digestSetAt,
    reviewWeekday: row.reviewWeekday, reviewTime: hhmm(row.reviewTime), reviewSetAt: row.reviewSetAt,
    quiet: row.quietFrom && row.quietTo ? { from: hhmm(row.quietFrom), to: hhmm(row.quietTo) } : null, hideContent: row.hideContent,
  };
}

export const getSettings = (userId: string) => asUser(userId, (tx) => readSettings(tx, userId), { accessMode: "read only" });

export async function saveSettings(userId: string, input: SettingsInput): Promise<void> {
  await asUser(userId, async (tx) => {
    const before = await readSettings(tx, userId);
    const values = {
      // Kinds of a newer version stay as they were.
      mutedKinds: [...knownKinds.filter((kind) => !input.on.includes(kind)), ...before.muted.filter((kind) => !knownKinds.some((known) => known === kind))],
      digestTime: input.digestTime, reviewWeekday: input.reviewWeekday ?? before.reviewWeekday, reviewTime: input.reviewTime ?? before.reviewTime,
      quietFrom: input.quiet?.from ?? null, quietTo: input.quiet?.to ?? null, hideContent: input.hideContent,
    };
    const digestMoved = input.on.includes("digest") && (before.muted.includes("digest") || before.digestTime !== input.digestTime);
    const reviewMoved = input.on.includes("review") && (before.muted.includes("review")
      || before.reviewTime !== values.reviewTime || before.reviewWeekday !== values.reviewWeekday);
    await tx.insert(notificationSettings).values({ userId, ...values }).onConflictDoUpdate({
      target: notificationSettings.userId,
      set: { ...values, updatedAt: sql`now()`, ...(digestMoved ? { digestSetAt: sql`now()` } : {}), ...(reviewMoved ? { reviewSetAt: sql`now()` } : {}) },
    });
  });
}
