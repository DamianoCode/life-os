import { z } from "zod";
import { noticeKinds } from "./kinds";
import type { QuietHours } from "./quiet";

export type NotificationSettings = {
  /** Kinds turned off; may name ones this version does not know. */
  muted: readonly string[];
  digestTime: string;
  /** See `notification_settings.digest_set_at`. */
  digestSetAt: Date | null;
  /** ISO weekday (1 = Monday) and time of "Przegląd tygodnia"; `reviewSetAt` as for the digest. */
  reviewWeekday: number;
  reviewTime: string;
  reviewSetAt: Date | null;
  quiet: QuietHours;
  hideContent: boolean;
};

export const defaultSettings: NotificationSettings = {
  muted: [], digestTime: "07:30", digestSetAt: null, reviewWeekday: 7, reviewTime: "18:00", reviewSetAt: null,
  quiet: { from: "22:00", to: "07:00" }, hideContent: false,
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godziny w formacie GG:MM.");
export const knownKinds = noticeKinds.map(({ kind }) => kind);
export const settingsSchema = z.strictObject({
  /** Kinds turned on. */
  on: z.array(z.enum(knownKinds)),
  digestTime: time,
  /** Left out (a page from before there was a review): stays as it is. */
  reviewWeekday: z.coerce.number().int().min(1).max(7).optional(),
  reviewTime: time.optional(),
  quiet: z.strictObject({ from: time, to: time }).refine(({ from, to }) => from !== to, "Cisza nocna musi mieć różne godziny.").nullable(),
  hideContent: z.boolean(),
});
export type SettingsInput = z.output<typeof settingsSchema>;
