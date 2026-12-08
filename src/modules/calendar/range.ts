import { addDays, parseIsoDay } from "../../lib/iso-day";

export function validateCalendarRange(from: string, to: string): void {
  const lastDay = addDays(from, 41);
  parseIsoDay(to);
  if (from < "2000-01-01" || to > "2100-12-31" || from > to || to > lastDay) {
    throw new RangeError("Zakres kalendarza musi obejmować od 1 do 42 dni w latach 2000–2100.");
  }
}
