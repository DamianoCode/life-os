import { parseIsoDay } from "../../lib/iso-day";

export type ExpiryStatus = "expired" | "soon" | "week" | "ok" | "none";

const MS_PER_DAY = 86_400_000;

/** Whole days from `today` to `expiresOn`; negative when `expiresOn` is in the past. */
export function daysUntil(expiresOn: string, today: string): number {
  return Math.round((parseIsoDay(expiresOn).getTime() - parseIsoDay(today).getTime()) / MS_PER_DAY);
}

export function expiryStatus(expiresOn: string | null, today: string): ExpiryStatus {
  if (expiresOn === null) return "none";
  const days = daysUntil(expiresOn, today);
  if (days < 0) return "expired";
  if (days <= 3) return "soon";
  if (days <= 7) return "week";
  return "ok";
}
