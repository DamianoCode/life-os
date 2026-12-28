/** The household's calendar is always Europe/Warsaw, regardless of the server's time zone. */
export const householdTimeZone = "Europe/Warsaw";

const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: householdTimeZone,
});

/** Calendar day in Warsaw for the given instant, as ISO `YYYY-MM-DD`. */
export function todayInWarsaw(now = new Date()): string {
  const parts = dayKeyFormat.formatToParts(now);
  return ["year", "month", "day"].map((kind) => parts.find(({ type }) => type === kind)?.value).join("-");
}

/** Calendar month in Warsaw for the given instant, as `YYYY-MM`. */
export function currentMonthInWarsaw(now = new Date()): string {
  return todayInWarsaw(now).slice(0, 7);
}

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: householdTimeZone });

/** Wall-clock time in Warsaw for the given instant, as `HH:MM`. */
export function timeInWarsaw(now = new Date()): string {
  return timeFormat.format(now);
}

const minuteMs = 60_000;
const dayMs = 86_400_000;

/** How far Warsaw's clock is ahead of UTC at the instant, in ms. */
function warsawOffset(instant: number): number {
  const at = new Date(instant);
  return Date.parse(`${todayInWarsaw(at)}T${timeInWarsaw(at)}:00Z`) - Math.floor(instant / minuteMs) * minuteMs;
}

/**
 * The instant at which Warsaw's clock shows `time` (`HH:MM`) on `day`. When the clocks go back an hour comes twice: the first
 * one counts. When they go forward an hour is missing: the instant is as long after midnight as the time says (02:30 → 03:30).
 */
export function warsawInstant(day: string, time: string): Date {
  const local = Date.parse(`${day}T${time}:00Z`);
  if (Number.isNaN(local)) throw new RangeError(`Invalid day or time: ${JSON.stringify([day, time])}`);
  const before = warsawOffset(local - dayMs);
  const after = warsawOffset(local + dayMs);
  const fits = [before, after].find((offset) => warsawOffset(local - offset) === offset);
  return new Date(local - (fits ?? before));
}
