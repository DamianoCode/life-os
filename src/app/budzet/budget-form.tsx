"use client";

import { useActionState, useEffect, useState } from "react";
import { FormMessage } from "@/app/forms";
import { saveBudgetAction } from "@/modules/budget/actions";
import { categoryLabels, formatAmount, inputAmount, parseAmount } from "@/modules/budget/plan";
import type { BudgetPlan } from "@/modules/budget/service";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";

function AmountInput({ field, label, value, saved, error, onChange }: {
  field: string;
  label: string;
  value: string;
  saved?: string;
  error?: string;
  onChange: (field: string, value: string) => void;
}) {
  const errorId = `plan-error-${field}`;
  return (
    <label className="budget-input">
      <span>{label}{saved !== undefined && <small>Zapisano {saved} zł</small>}</span>
      <input name={field} inputMode="decimal" maxLength={15} required
        value={value} onChange={(event) => onChange(field, event.target.value)}
        aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
      {error && <span id={errorId} className="form-error budget-field-error">{error}</span>}
    </label>
  );
}

function sumAmounts(amounts: (bigint | null)[]) {
  return amounts.reduce<bigint | null>((sum, amount) => sum === null || amount === null ? null : sum + amount, 0n);
}

export function BudgetForm({ userId, householdId, month, plan, plannedSavings }: {
  userId: string;
  householdId: string;
  month: string;
  plan: Pick<BudgetPlan, "revision" | "limits" | "contributions" | "formerContributions">;
  plannedSavings: bigint;
}) {
  const [state, action, pending] = useActionState(saveBudgetAction, {});
  const { values, save } = useFormDraft("plan", userId, householdId, month);
  const formRef = useFieldErrorFocus(state.fieldErrors, pending);
  const [reviewedConflict, setReviewedConflict] = useState<typeof state>();
  const contributionFields = plan.contributions.map(({ userId: participantId, name, amount }) => ({
    field: `contribution:${participantId}`, label: name, amount,
  }));
  const limitFields = plan.limits.map(({ category, amount }) => ({
    field: `limit:${category}`, label: categoryLabels[category], amount,
  }));
  const savedValues = Object.fromEntries([...contributionFields, ...limitFields].map(({ field, amount }) => [field, inputAmount(amount)]));
  const hasChanges = Object.keys(savedValues).some((field) => values[field] !== undefined);
  const needsReview = (values.revision !== undefined && values.revision !== String(plan.revision))
    || (state.conflict && reviewedConflict !== state);
  const contributions = sumAmounts([
    ...contributionFields.map(({ field }) => parseAmount(values[field] ?? savedValues[field])),
    ...plan.formerContributions.map(({ plannedMinor }) => plannedMinor),
  ]);
  const limits = sumAmounts(limitFields.map(({ field }) => parseAmount(values[field] ?? savedValues[field])));
  const margin = contributions === null || limits === null ? null : contributions - limits - plannedSavings;
  const marginLabel = margin === null ? "Saldo planu" :
    margin < 0n ? "Planowany niedobór" : margin > 0n ? "Planowana nadwyżka" : "Plan zrównoważony";

  useEffect(() => {
    if (state.notice) save({});
  }, [state, save]);

  function change(field: string, value: string) {
    const next = { ...values, revision: values.revision ?? String(plan.revision), [field]: value };
    if (value === savedValues[field]) delete next[field];
    save(Object.keys(savedValues).some((name) => next[name] !== undefined) ? next : {});
  }

  function acceptUpdatedPlan() {
    const next = Object.fromEntries(Object.keys(savedValues)
      .filter((field) => values[field] !== undefined && values[field] !== savedValues[field])
      .map((field) => [field, values[field]]));
    save(Object.keys(next).length > 0 ? { ...next, revision: String(plan.revision) } : {});
    setReviewedConflict(state);
  }

  function renderAmountInput({ field, label }: { field: string; label: string }) {
    const value = values[field] ?? savedValues[field];
    return <AmountInput key={field} field={field} label={label} value={value} onChange={change}
      saved={needsReview && values[field] !== undefined ? savedValues[field] : undefined}
      error={parseAmount(value) === null ? state.fieldErrors?.[field] : undefined} />;
  }

  return (
    <form ref={formRef} action={action} className="dashboard-grid budget-form">
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="revision" value={plan.revision} />
      <div className="budget-fields field-stack">
        <fieldset disabled={pending}>
          <legend>Planowane wpłaty</legend>
          {contributionFields.map(renderAmountInput)}
          {plan.formerContributions.map(({ participantUserId, participantName, plannedMinor }) => (
            <p className="budget-former" key={participantUserId}>
              <span>{participantName} <small>były domownik</small></span>
              <span>{formatAmount(plannedMinor)}</span>
            </p>
          ))}
        </fieldset>
        <fieldset disabled={pending}>
          <legend>Limity kategorii</legend>
          {limitFields.map(renderAmountInput)}
        </fieldset>
      </div>
      <section className="form-panel budget-summary">
        <h3>{hasChanges ? "Plan po zmianach" : plan.revision ? "Zapisany plan" : "Podsumowanie planu"}</h3>
        <dl aria-label="Podsumowanie planu">
          <div><dt>Planowane wpłaty</dt><dd>{contributions === null ? "—" : formatAmount(contributions)}</dd></div>
          <div><dt>Suma limitów</dt><dd>{limits === null ? "—" : formatAmount(limits)}</dd></div>
          {plannedSavings > 0n && <div><dt>Plan odkładania na cele</dt><dd>{formatAmount(plannedSavings)}</dd></div>}
          <div><dt>{marginLabel}</dt><dd>{margin === null ? "—" : formatAmount(margin)}</dd></div>
        </dl>
        <FormMessage state={hasChanges ? { error: state.error } : state} />
        {needsReview && (
          <>
            <p className="form-error" role="alert">Plan lub lista domowników zmieniły się. Sprawdź najnowsze wartości przed zapisem szkicu.</p>
            <button type="button" className="secondary" onClick={acceptUpdatedPlan} disabled={pending}>Zachowaj zmiany w aktualnym planie</button>
          </>
        )}
        <button className="primary" disabled={pending || needsReview}>{pending ? "Zapisywanie…" : "Zapisz plan"}</button>
      </section>
    </form>
  );
}
