import Link from "next/link";
import type { CalendarItem } from "@/modules/calendar/types";
import { dayLoad } from "@/modules/week-review/load";
import { calendarItemKey } from "@/modules/calendar/group";
import { EntryLink } from "../_calendar/calendar-views";
import { CaptureTrigger } from "../_capture/capture-trigger";
import { dayLabel } from "../_meal-plan/plan-text";
import { taskCount } from "../_tasks/task-dates";
import { isOpenTask, readWeek, reviewTask, type Overview } from "./review-data";
import type { StepContext } from "./review-bar";
import { DayTask, DecisionStep, TaskDecisionList } from "./task-decisions";
import { thingsLabel } from "./past-step";

/** The coming days with what is on them; tasks without a day can be put on one. */
export async function WeekStep({ context, overview, userId, today, addHref, unlock }: {
  context: StepContext; overview: Overview; userId: string; today: string; addHref: string;
  /** What would add the missing steps, for a home that has only begun. */
  unlock: { text: string; href: string; label: string } | null;
}) {
  const { days, byDay, targets } = await readWeek(userId, context.householdId, context.week, today);
  const open = new Map(overview.rows.map((task) => [task.id, task]));
  const { undated } = overview;
  const ahead = days.filter((day) => day >= today);
  const empty = undated.length === 0 && ahead.every((day) => (byDay.get(day) ?? []).every(({ kind }) => kind === "meal"));
  const rowOf = (item: CalendarItem) => {
    const task = isOpenTask(item) ? open.get(item.id) : undefined;
    return <li key={calendarItemKey(item)}>{task ? <DayTask task={reviewTask(task)} /> : <EntryLink item={item} today={today} />}</li>;
  };
  return (
    <DecisionStep context={context} days={targets} people={overview.people} today={today}>
      {empty && (
        <section className="panel review-start">
          <h2>Ten tydzień jest jeszcze pusty</h2>
          <p className="review-quiet">Dopisz, co już wiadomo: wizytę, trening, coś do załatwienia. Wystarczy jedno zdanie.</p>
          <CaptureTrigger href={addHref} className="secondary review-add">Dodaj zadanie albo wydarzenie</CaptureTrigger>
        </section>
      )}
      {undated.length > 0 && (
        <section className="panel" aria-labelledby="review-undated-heading">
          <div className="panel-heading"><h2 id="review-undated-heading">Bez terminu</h2><span>{taskCount(undated.length)}</span></div>
          <p className="review-quiet">Dotknij dnia, w którym to zrobicie. Reszta poczeka.</p>
          <TaskDecisionList tasks={undated.map(reviewTask)} label="Zadania bez terminu" />
        </section>
      )}
      {!empty && (
        <ol className="review-week">
          {ahead.map((day) => {
            const items = (byDay.get(day) ?? []).filter(({ kind }) => kind !== "meal");
            const { count, full } = dayLoad(items);
            return (
              <li key={day} className="panel review-day" data-full={full || undefined} data-empty={items.length === 0 || undefined}>
                <h2>{dayLabel(day)}{full ? <span className="review-day-full">pełny dzień · {thingsLabel(count)}</span>
                  : items.length === 0 && <span className="review-day-note">wolne</span>}</h2>
                {items.length > 0 && <ul className="cal-entries">{items.map(rowOf)}</ul>}
              </li>
            );
          })}
        </ol>
      )}
      {unlock && <p className="review-unlock">{unlock.text} <Link href={unlock.href}>{unlock.label}</Link></p>}
    </DecisionStep>
  );
}
