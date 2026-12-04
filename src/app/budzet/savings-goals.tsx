import { randomUUID } from "node:crypto";
import { formatAmount, formatMonth } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { goalForecast, shiftMonth } from "@/modules/budget/summary";
import { SavingsGoalForm } from "./savings-goal-form";

const milestones = [
  { percent: 100, label: "Cel osiągnięty" },
  { percent: 75, label: "Trzy czwarte drogi za wami" },
  { percent: 50, label: "Połowa drogi za wami" },
  { percent: 25, label: "Ćwierć drogi za wami" },
];

/** A jar that fills with the reserved share of the goal; ticks mark the quarter milestones. */
export function GoalJar({ id, percent }: { id: string; percent: number }) {
  const top = 22;
  const bottom = 76;
  const level = bottom - (bottom - top) * (percent / 100);
  return (
    <svg className="goal-jar" viewBox="0 0 64 80" width="64" height="80" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={`jar-${id}`}>
          <path d="M15 18h34v3c6 3 9 8 9 14v32c0 6-4 10-10 10H16c-6 0-10-4-10-10V35c0-6 3-11 9-14z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#jar-${id})`}>
        <rect className="goal-jar-glass" x="0" y="0" width="64" height="80" />
        <g className="goal-jar-fill" style={{ transformOrigin: `32px ${bottom}px` }}>
          <rect className="goal-jar-liquid" x="0" y={level} width="64" height={80 - level} />
          {percent > 0 && percent < 100 && <rect className="goal-jar-surface" x="0" y={level} width="64" height="2.5" />}
        </g>
        {[25, 50, 75].map((tick) => (
          <line key={tick} className={percent >= tick ? "goal-jar-tick goal-jar-tick-passed" : "goal-jar-tick"}
            x1="50" x2="58" y1={bottom - (bottom - top) * tick / 100} y2={bottom - (bottom - top) * tick / 100} />
        ))}
      </g>
      <path className="goal-jar-outline" d="M15 18h34v3c6 3 9 8 9 14v32c0 6-4 10-10 10H16c-6 0-10-4-10-10V35c0-6 3-11 9-14z" />
      <rect className="goal-jar-lid" x="12" y="9" width="40" height="9" rx="2.5" />
    </svg>
  );
}

export function SavingsGoals({ householdId, month, currentMonth, goals, availableMinor }: {
  householdId: string;
  month: string;
  /**
   * Reservations are today's state and already include what was set aside this month, so the forecast is shown only
   * for the current month and counts that month's plan from the next month on.
   */
  currentMonth: string;
  goals: SavingsGoal[];
  availableMinor: bigint;
}) {
  const saved = goals.reduce((total, goal) => total + goal.reservedMinor, 0n);
  const target = goals.reduce((total, goal) => total + goal.targetMinor, 0n);
  return (
    <section className="budget-planning savings" aria-labelledby="savings-heading" data-tab="cele">
      <div className="savings-heading">
        <div>
          <h2 id="savings-heading" tabIndex={-1}>Cele oszczędzania</h2>
          <p className="expense-hint">
            {goals.length ? <>Razem odłożone: <strong className="savings-total">{formatAmount(saved)}</strong> z {formatAmount(target)}</>
              : "Dodaj wspólny cel, np. wyjazd. Zaplanuj kwotę na miesiąc i odkładaj z wpłaconych środków."}
          </p>
        </div>
        <SavingsGoalForm key={householdId} householdId={householdId} requestKey={randomUUID()} scope={{ kind: "create" }} />
      </div>
      {goals.length > 0 && (
        <ul className="savings-goal-list">
          {goals.map((goal) => {
            const progress = goal.reservedMinor >= goal.targetMinor ? 100 : Number(goal.reservedMinor * 10_000n / goal.targetMinor) / 100;
            const missing = goal.targetMinor - goal.reservedMinor;
            const forecast = month === currentMonth ? goalForecast(missing, goal.plannedMinor, shiftMonth(currentMonth, 1)) : null;
            const milestone = milestones.find(({ percent }) => progress >= percent);
            return (
              <li key={goal.id} aria-labelledby={`savings-${goal.id}`}
                className={progress >= 100 ? "savings-goal savings-goal-done" : "savings-goal"}>
                <GoalJar id={goal.id} percent={progress} />
                <div className="savings-goal-body">
                  <h3 id={`savings-${goal.id}`}>{goal.title}</h3>
                  <p className="savings-goal-percent">{Math.floor(progress)}%</p>
                  {milestone && <p className="savings-milestone">{milestone.label}</p>}
                  <progress className="sr-only" max={100} value={progress}
                    aria-label={`Postęp celu ${goal.title}`} aria-valuetext={`${formatAmount(goal.reservedMinor)} z ${formatAmount(goal.targetMinor)}`} />
                </div>
                <dl className="savings-goal-amounts">
                  <div><dt>Zarezerwowano</dt><dd>{formatAmount(goal.reservedMinor)}</dd></div>
                  <div><dt>Kwota docelowa</dt><dd>{formatAmount(goal.targetMinor)}</dd></div>
                  <div><dt>Plan · {formatMonth(month)}</dt><dd>{formatAmount(goal.plannedMinor)}</dd></div>
                </dl>
                <p className="savings-goal-forecast">
                  {missing <= 0n ? "Pieniądze na ten cel są już odłożone."
                    : forecast ? <>Brakuje {formatAmount(missing)}. Przy {formatAmount(goal.plannedMinor)} miesięcznie od przyszłego miesiąca przewidywany termin to <strong>{formatMonth(forecast)}</strong>.</>
                    : month !== currentMonth ? <>Brakuje {formatAmount(missing)}.</>
                    : <>Brakuje {formatAmount(missing)}. Zaplanuj odłożenie, a pokażemy, kiedy osiągniecie cel.</>}
                </p>
                <div className="savings-goal-actions">
                  <SavingsGoalForm householdId={householdId} requestKey={randomUUID()}
                    scope={{ kind: "move", goalId: goal.id, reservedMinor: goal.reservedMinor, availableMinor }} />
                  <SavingsGoalForm key={month} householdId={householdId} requestKey={randomUUID()}
                    scope={{ kind: "plan", goalId: goal.id, month, plannedMinor: goal.plannedMinor }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
