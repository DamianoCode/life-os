import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw, warsawInstant } from "../../../lib/warsaw-date";
import { listEventNotices, type EventNotice } from "../../calendar/events";
import { reminderLead } from "../reminder";
import type { NoticeSource } from "./source";
import { clock, reminderWindow, whenText } from "./when";

/** The event's own panel in the calendar. */
function eventPath({ id, householdId, day, occurrence }: EventNotice): string {
  const params = new URLSearchParams(householdId ? { dom: householdId } : {});
  params.set("panel", day);
  params.set("wydarzenie", id);
  if (occurrence) params.set("wystapienie", occurrence);
  return `/kalendarz?${params}`;
}

/** An event with a start time; every occurrence of a repeating one on its own, changed and deleted dates included. */
export const eventReminders: NoticeSource = {
  kind: "event",
  timed: true,
  async find({ userId, now }) {
    const today = todayInWarsaw(now);
    const events = await listEventNotices(userId, addDays(today, -1), addDays(today, 2));
    return events.flatMap((event) => {
      const { day, startTime, endTime, location } = event;
      const lead = reminderLead("event", event.reminderMinutes);
      if (lead === null || startTime === null) return [];
      const window = reminderWindow(warsawInstant(day, startTime), lead);
      if (event.scheduledAt && window.due < event.scheduledAt) return [];
      return [{
        key: `event:${event.id}:${event.occurrence ?? "-"}:${window.due.toISOString()}`, ...window,
        message: () => ({
          title: event.title, path: eventPath(event),
          body: `${whenText(day, startTime, now)}${endTime ? `–${clock(endTime)}` : ""}${location ? `\n${location}` : ""}`,
        }),
      }];
    });
  },
};
