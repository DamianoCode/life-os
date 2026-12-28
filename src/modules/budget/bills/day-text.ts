const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const fullDayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "10 grudnia", or with the year when it is not `year` ("10 stycznia 2027"). */
export function dayText(day: string, year = day.slice(0, 4)): string {
  return (day.startsWith(year) ? dayFormat : fullDayFormat).format(new Date(`${day}T00:00:00Z`));
}
