import { barShare } from "@/modules/budget/summary";
import { formatAmount } from "@/modules/budget/plan";
import { taskCount } from "../_tasks/task-dates";
import { plural } from "../_recipes/recipe-text";
import { StrokeIcon } from "../icons";
import { readWeek, reviewTask, type Overview } from "./review-data";
import type { StepContext } from "./review-bar";
import { inMonth } from "./review-text";
import { DecisionStep, TaskDecisionList } from "./task-decisions";

const named = 4;

/** What got done, what it cost, and the leftovers to decide about. */
export async function PastStep({ context, overview, userId, today }: { context: StepContext; overview: Overview; userId: string; today: string }) {
  const { targets } = await readWeek(userId, context.householdId, context.week, today);
  const { done, money, overdue, people } = overview;
  const more = done.length - named;
  return (
    <DecisionStep context={context} days={targets} people={people} today={today}>
      <section className="panel review-done" aria-labelledby="review-done-heading">
        <span className="review-done-mark" aria-hidden="true"><StrokeIcon size={24}><path d="m5.5 12.5 4 4 9-9" /></StrokeIcon></span>
        <div>
          <h2 id="review-done-heading">
            {done.length === 0 ? "Spokojny tydzień" : `Zrobione: ${taskCount(done.length)}`}
          </h2>
          <p>{done.length === 0 ? "Na liście nie ma nic odhaczonego. Też tak bywa." : <>
            {done.slice(0, named).map(({ title }) => title).join(", ")}{more > 0 && ` i jeszcze ${more}`}. Dobra robota.
          </>}</p>
        </div>
      </section>
      {money && (money.week > 0n || money.limit > 0n) && <Spending money={money} />}
      <section className="panel review-overdue" aria-labelledby="review-overdue-heading">
        <div className="panel-heading"><h2 id="review-overdue-heading">Zostało z wcześniej</h2>
          {overdue.length > 0 && <span>{taskCount(overdue.length)}</span>}</div>
        {overdue.length > 0 && <p className="review-quiet">Dotknij dnia, żeby przełożyć. Czego nie ruszysz, zostaje bez zmian.</p>}
        <TaskDecisionList tasks={overdue.map(reviewTask)} late label="Zaległe zadania" />
        {overdue.length === 0 && <p className="review-quiet review-when-empty">Nic zaległego. Można patrzeć do przodu.</p>}
      </section>
    </DecisionStep>
  );
}

function Spending({ money: { month, week, spent, limit } }: { money: NonNullable<Overview["money"]> }) {
  const left = limit - spent;
  const when = inMonth(month);
  return (
    <section className="panel review-money" aria-labelledby="review-money-heading">
      <div className="panel-heading"><h2 id="review-money-heading">Wydatki domu</h2></div>
      <p className="side-card-figure">{formatAmount(week)} <span>w minionym tygodniu</span></p>
      {limit > 0n ? (
        <>
          <div className="category-bar review-money-bar" data-over={left < 0n || undefined} aria-hidden="true">
            <span style={{ width: `${left < 0n ? barShare(limit, spent) : barShare(spent, limit)}%` }} />
            {left < 0n && <span className="category-bar-over" />}
          </div>
          <p className="review-quiet">
            Razem {when}: {formatAmount(spent)} z limitu {formatAmount(limit)}. {left < 0n
              ? <strong className="review-over">Ponad limit o {formatAmount(-left)}.</strong> : <>Zostało <strong>{formatAmount(left)}</strong>.</>}
          </p>
        </>
      ) : <p className="review-quiet">Razem {when}: {formatAmount(spent)}.</p>}
    </section>
  );
}

export const thingsLabel = (count: number) => `${count} ${plural(count, "rzecz", "rzeczy", "rzeczy")}`;
