/** Polish words for repeating tasks: the short mark in a row and the whole repeat in the forms. */
import type { TaskSeriesRule } from "../../modules/tasks/repeat";
import { everyLabel, intervalUnit, repeatSummary } from "../_calendar/repeat-text";

const lowerFirst = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);

/** "co 2 tygodnie", "codziennie", "14 dni po wykonaniu" */
export function taskRepeatLabel(series: TaskSeriesRule): string {
  return series.mode === "calendar"
    ? lowerFirst(everyLabel(series.rule.frequency, series.rule.interval))
    : `${series.interval} ${intervalUnit(series.frequency, series.interval)} po wykonaniu`;
}

/** "Co 2 tygodnie: pn, czw · do 30 cze 2027", "14 dni po wykonaniu" */
export const taskRepeatSummary = (series: TaskSeriesRule) =>
  series.mode === "calendar" ? repeatSummary(series.startDay, series.rule) : taskRepeatLabel(series);
