import Link from "next/link";
import { calendarItemKey } from "@/modules/calendar/group";
import { getShoppingSnapshot } from "@/modules/kitchen/shopping-snapshot";
import { dayLoad } from "@/modules/week-review/load";
import { EntryLink } from "../_calendar/calendar-views";
import { dayLabel, slotLabels } from "../_meal-plan/plan-text";
import { itemCount } from "../_shopping/list-estimate";
import { FinishBar } from "./finish-bar";
import { readWeek, type Overview } from "./review-data";
import type { StepContext } from "./review-bar";

/** The whole week on one screen, the same for everyone at home but for private things, and "Gotowe". */
export async function SummaryStep({ context, overview, userId, today, finished, homeHref }: {
  context: StepContext; overview: Overview; userId: string; today: string;
  /** Who finished it and when, already in words. */
  finished: string | null;
  homeHref: string;
}) {
  const { householdId } = context;
  const [{ days, byDay }, list] = await Promise.all([
    readWeek(userId, householdId, context.week, today), householdId ? getShoppingSnapshot(userId, householdId) : null,
  ]);
  const ahead = days.filter((day) => day >= today);
  const toBuy = list?.filter(({ checked }) => !checked).length ?? 0;
  const { overdue } = overview;
  return (
    <>
      {finished && (
        <section className="panel review-ending" aria-labelledby="review-ending-heading">
          <svg className="review-ending-mark" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">
            <circle cx="32" cy="32" r="29" /><path d="m20 33.5 8.5 8.5L45 24.5" />
          </svg>
          <h2 id="review-ending-heading">Tydzień ułożony</h2>
          <p>Reszta może poczekać do następnego razu. Dobrego tygodnia!</p>
          <p className="review-quiet">„Gotowe”: {finished}</p>
        </section>
      )}
      <ol className="review-week review-summary">
        {ahead.map((day) => {
          const all = byDay.get(day) ?? [];
          const items = all.filter(({ kind }) => kind !== "meal");
          const meals = all.flatMap((item) => item.kind === "meal" ? [item] : []);
          const { full } = dayLoad(items);
          return (
            <li key={day} className="panel review-day" data-full={full || undefined} data-empty={all.length === 0 || undefined}>
              <h2>{dayLabel(day)}{full ? <span className="review-day-full">pełny dzień</span> : all.length === 0 && <span className="review-day-note">wolne</span>}</h2>
              {items.length > 0 && <ul className="cal-entries">{items.map((item) => <li key={calendarItemKey(item)}><EntryLink item={item} today={today} /></li>)}</ul>}
              {meals.length > 0 && (
                <dl className="review-menu">
                  {meals.map((meal) => <div key={meal.id}><dt>{slotLabels[meal.slot]}</dt><dd>{meal.title}</dd></div>)}
                </dl>
              )}
            </li>
          );
        })}
      </ol>
      {(householdId || overdue.length > 0) && (
        <section className="panel review-loose" aria-label="Poza dniami">
          {householdId && <p>Lista zakupów: <Link href={`/zakupy?dom=${encodeURIComponent(householdId)}`}>{toBuy === 0 ? "pusta" : `${itemCount(toBuy)} do kupienia`}</Link></p>}
          {overdue.length > 0 && <p>Zaległe zadania bez nowego dnia: {overdue.length}</p>}
        </section>
      )}
      <FinishBar context={context} finished={finished !== null} homeHref={homeHref} />
    </>
  );
}
