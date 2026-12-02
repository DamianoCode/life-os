"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/app/forms";
import { saveBudgetAction } from "@/modules/budget/actions";
import { categoryLabels, formatAmount, inputAmount } from "@/modules/budget/plan";
import type { BudgetPlan } from "@/modules/budget/service";

function AmountInput({ field, label, amount }: { field: string; label: string; amount: bigint }) {
  const [value, setValue] = useState(inputAmount(amount));
  return (
    <label className="budget-input">
      <span>{label}</span>
      <input name={field} inputMode="decimal" maxLength={15} required
        value={value} onChange={(event) => setValue(event.target.value)} />
    </label>
  );
}

export function BudgetForm({ householdId, month, plan }: {
  householdId: string; month: string; plan: Omit<BudgetPlan, "expenses">;
}) {
  const [state, action, pending] = useActionState(saveBudgetAction, {});
  const contributions = plan.contributions.reduce((sum, item) => sum + item.amount, 0n)
    + plan.formerContributions.reduce((sum, item) => sum + item.plannedMinor, 0n);
  const limits = plan.limits.reduce((sum, item) => sum + item.amount, 0n);
  const margin = contributions - limits;

  return (
    <form action={action} className="dashboard-grid budget-form">
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="revision" value={plan.revision} />
      <div className="budget-fields field-stack" key={plan.revision}>
        <fieldset disabled={pending}>
          <legend>Planowane wpłaty</legend>
          {plan.contributions.map(({ userId, name, amount }) => (
            <AmountInput key={userId} field={`contribution:${userId}`} label={name} amount={amount} />
          ))}
          {plan.formerContributions.map(({ participantUserId, participantName, plannedMinor }) => (
            <p className="budget-former" key={participantUserId}>
              <span>{participantName} <small>były domownik</small></span>
              <span>{formatAmount(plannedMinor)}</span>
            </p>
          ))}
        </fieldset>
        <fieldset disabled={pending}>
          <legend>Limity kategorii</legend>
          {plan.limits.map(({ category, amount }) => (
            <AmountInput key={category} field={`limit:${category}`} label={categoryLabels[category]} amount={amount} />
          ))}
        </fieldset>
      </div>
      <section className="form-panel budget-summary">
        <h2>{plan.revision ? "Zapisany plan" : "Nowy plan"}</h2>
        <dl aria-label="Podsumowanie planu">
          <div><dt>Planowane wpłaty</dt><dd>{formatAmount(contributions)}</dd></div>
          <div><dt>Suma limitów</dt><dd>{formatAmount(limits)}</dd></div>
          <div><dt>{margin < 0n ? "Planowany niedobór" : "Planowana nadwyżka"}</dt><dd>{formatAmount(margin)}</dd></div>
        </dl>
        <FormMessage state={state} />
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz plan"}</button>
      </section>
    </form>
  );
}
