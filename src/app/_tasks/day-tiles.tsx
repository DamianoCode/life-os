"use client";

import { isoWeekday } from "@/modules/calendar/recurrence";
import { dayLabel, dayNumber } from "../_meal-plan/plan-text";

/** A day a task can go to; `load` says how much is already on it, where that is known. */
export type DayTile = { day: string; past?: boolean; load?: { count: number; full: boolean } };

/** Short enough for seven in a row at 320 px. */
const tileDays = ["pn", "wt", "śr", "czw", "pt", "sob", "nd"];

const loadText = ({ count, full }: { count: number; full: boolean }) =>
  count === 0 ? "wolny" : full ? `pełny dzień, na liście ${count}` : `na liście ${count}`;

/** Submit buttons of the form around them, one per day: `day` is the one tapped. The day the task is on is marked. */
export function DayTiles({ days, current, onTap }: { days: readonly DayTile[]; current: string | null; onTap?: (day: string) => void }) {
  return (
    <div className="day-tiles">
      {days.map(({ day, past, load }) => (
        <button key={day} name="day" value={day} disabled={past} aria-pressed={current === day} data-full={load?.full || undefined}
          aria-label={[dayLabel(day), load && loadText(load)].filter(Boolean).join(", ")} onClick={onTap && (() => onTap(day))}>
          <small>{tileDays[isoWeekday(day) - 1]}</small>
          <span>{dayNumber(day)}</span>
          {load && <span className="day-tile-dots" aria-hidden="true">{Array.from({ length: Math.min(load.count, 5) }, (_, index) => <i key={index} />)}</span>}
        </button>
      ))}
    </div>
  );
}
