import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw, warsawInstant } from "../../../lib/warsaw-date";
import { isoWeekday } from "../../calendar/recurrence";
import { reviewHref } from "../../week-review/href";
import { findWaitingReview } from "../../week-review/service";
import { remindedWeek } from "../../week-review/week";
import { afterQuiet } from "../quiet";
import type { NotificationSettings } from "../settings-form";
import type { NoticeSource } from "./source";

const lateMs = 4 * 60 * 60_000;

/**
 * This week's invitation at the chosen day and time, or when the quiet hours it falls into end; `null` when it is not its
 * day. A time already past when it was chosen does not count, as for the digest.
 */
export function reviewWindow(now: Date, { reviewWeekday, reviewTime, reviewSetAt, quiet }: Pick<NotificationSettings, "reviewWeekday" | "reviewTime" | "reviewSetAt" | "quiet">) {
  const today = todayInWarsaw(now);
  // Chosen for a quiet evening, it comes the next morning.
  for (const day of [addDays(today, -1), today]) {
    if (isoWeekday(day) !== reviewWeekday) continue;
    const chosen = warsawInstant(day, reviewTime);
    const due = afterQuiet(chosen, quiet);
    const expires = new Date(due.getTime() + lateMs);
    if (now <= expires && !(reviewSetAt && chosen < reviewSetAt)) return { week: remindedWeek(day), due, expires };
  }
  return null;
}

/** "Przegląd tygodnia", once for each week, unless the household has finished it or the person said not this week. */
export const weekReviewInvitation: NoticeSource = {
  kind: "review",
  timed: false,
  async find({ userId, now, settings }) {
    const window = reviewWindow(now, settings);
    if (!window || now < window.due) return [];
    const waiting = await findWaitingReview(userId, window.week);
    return waiting === null ? [] : [{
      key: `review:${window.week}`, due: window.due, expires: window.expires,
      message: () => ({
        title: "Kwadrans na przegląd tygodnia", body: "Zadania, obiady i zakupy ułożone na cały tydzień.",
        path: reviewHref({ ...waiting, week: window.week }),
      }),
    }];
  },
};
