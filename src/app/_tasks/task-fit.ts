import type { FitRow } from "@/modules/pulpit/fit";
import type { TaskRowData } from "./task-row";

/** Height of a task's row in a card of the Pulpit. Beside the texts: the circle, the person and the arrow. */
export function taskFitRow({ title, plannedFor, plannedTime, householdId, series, steps, note, assignedUserId }: TaskRowData, dated = true): FitRow {
  const beside = assignedUserId ? 7.2 : 5.1;
  const marks = [(dated ? plannedFor : plannedTime) && 12, householdId && 11, series && 22, steps.length > 0 && 6, note && 3].filter((width) => typeof width === "number");
  return {
    // "Wspólne" has a border around it.
    rem: householdId ? 4.05 : marks.length > 0 ? 3.95 : 3.6,
    wraps: [{ chars: title.length, font: 1, beside }, { chars: marks.reduce((sum, width) => sum + width, 0), font: .875, beside }],
  };
}
