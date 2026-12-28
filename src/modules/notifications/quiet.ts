import { addDays } from "../../lib/iso-day";
import { timeInWarsaw, todayInWarsaw, warsawInstant } from "../../lib/warsaw-date";

/** Quiet hours by Warsaw's clock, `HH:MM`; `null` = none. */
export type QuietHours = { from: string; to: string } | null;

/** From `from` up to, but not including, `to`; through midnight when `from` is the later one. */
export function isQuiet(instant: Date, quiet: QuietHours): boolean {
  if (!quiet || quiet.from === quiet.to) return false;
  const time = timeInWarsaw(instant);
  return quiet.from < quiet.to ? time >= quiet.from && time < quiet.to : time >= quiet.from || time < quiet.to;
}

/** The instant itself, or the end of the quiet hours it falls into. */
export function afterQuiet(instant: Date, quiet: QuietHours): Date {
  if (!quiet || !isQuiet(instant, quiet)) return instant;
  const day = todayInWarsaw(instant);
  return warsawInstant(timeInWarsaw(instant) < quiet.to ? day : addDays(day, 1), quiet.to);
}
