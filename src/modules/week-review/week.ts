/** Which week a review is about. Weeks are named by their Monday (ISO day); `today` is the Warsaw calendar day. Pure. */
import { addDays } from "../../lib/iso-day";
import { isoWeekday } from "../calendar/recurrence";

export const mondayOf = (day: string) => addDays(day, 1 - isoWeekday(day));

/** The weeks a review can be opened for: this one and the next. */
export const reviewableWeeks = (today: string): [current: string, next: string] => [mondayOf(today), addDays(mondayOf(today), 7)];

/** At the weekend the next week, from Monday to Wednesday this one; `null` on Thursday and Friday, when the person says which. */
export function suggestedWeek(today: string): string | null {
  const [current, next] = reviewableWeeks(today);
  const weekday = isoWeekday(today);
  return weekday >= 6 ? next : weekday <= 3 ? current : null;
}

/** The week the Pulpit invites to, from Saturday to Monday. */
export const invitedWeek = (today: string) => [6, 7, 1].includes(isoWeekday(today)) ? suggestedWeek(today) : null;

/** The week a reminder on `day` is about: on a Thursday or a Friday the one ahead. */
export const remindedWeek = (day: string) => suggestedWeek(day) ?? reviewableWeeks(day)[1];

export const daysOf = (monday: string) => Array.from({ length: 7 }, (_, index) => addDays(monday, index));
