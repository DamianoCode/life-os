import { randomUUID } from "node:crypto";
import { formatAmount, formatMonth } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { SavingsGoalForm } from "./savings-goal-form";

export function SavingsGoals({ householdId, month, goals, availableMinor }: {
  householdId: string;
  month: string;
  goals: SavingsGoal[];
  availableMinor: bigint;
}) {
  return (
    <section className="budget-planning" aria-labelledby="savings-heading">
      <h2 id="savings-heading" tabIndex={-1}>Cele oszczędzania</h2>
      <p className="expense-hint">
        {goals.length ? "Plan dotyczy wybranego miesiąca. Postęp pokazuje pieniądze zarezerwowane ze wspólnej puli."
          : "Dodaj wspólny cel, np. wyjazd. Zaplanuj kwotę na miesiąc i odkładaj z wpłaconych środków."}
      </p>
      <div className="budget-actions">
        <SavingsGoalForm key={householdId} householdId={householdId} requestKey={randomUUID()} scope={{ kind: "create" }} />
      </div>
      {goals.length > 0 && (
        <ul className="savings-goal-list">
          {goals.map((goal) => {
            const progress = goal.reservedMinor >= goal.targetMinor ? 100 : Number(goal.reservedMinor * 10_000n / goal.targetMinor) / 100;
            return (
              <li key={goal.id} aria-labelledby={`savings-${goal.id}`}>
                <h3 id={`savings-${goal.id}`}>{goal.title}</h3>
                <dl className="budget-month-amounts">
                  <div><dt>Zarezerwowano</dt><dd>{formatAmount(goal.reservedMinor)}</dd></div>
                  <div><dt>Kwota docelowa</dt><dd>{formatAmount(goal.targetMinor)}</dd></div>
                  <div><dt>Plan · {formatMonth(month)}</dt><dd>{formatAmount(goal.plannedMinor)}</dd></div>
                </dl>
                <progress className="savings-progress" max={100} value={progress}
                  aria-label={`Postęp celu ${goal.title}`} aria-valuetext={`${formatAmount(goal.reservedMinor)} z ${formatAmount(goal.targetMinor)}`} />
                <div className="budget-actions">
                  <SavingsGoalForm key={month} householdId={householdId} requestKey={randomUUID()}
                    scope={{ kind: "plan", goalId: goal.id, month, plannedMinor: goal.plannedMinor }} />
                  <SavingsGoalForm householdId={householdId} requestKey={randomUUID()}
                    scope={{ kind: "move", goalId: goal.id, reservedMinor: goal.reservedMinor, availableMinor }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
