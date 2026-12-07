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
