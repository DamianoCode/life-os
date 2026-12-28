/** How full a day is, from its calendar items. Pure. */
import type { CalendarItem } from "../calendar/types";

/** From this many events and tasks a day is shown as full. */
export const fullDayFrom = 5;
/** An event in these hours leaves little time to cook. */
const evening = { from: "17:00", to: "22:00" };

export type DayLoad = { count: number; full: boolean; busyEvening: boolean };

export function dayLoad(items: readonly CalendarItem[]): DayLoad {
  const count = items.filter((item) => item.kind === "event" || (item.kind === "task" && !item.done)).length;
  const busyEvening = items.some((item) => item.kind === "event" && item.time !== null && item.time < evening.to
    && (item.endTime === null ? item.time >= evening.from : item.endTime > evening.from || item.endTime < item.time));
  return { count, full: count >= fullDayFrom, busyEvening };
}
