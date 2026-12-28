"use client";

import { useActionState, useEffect, useState } from "react";
import { FormMessage } from "@/app/forms";
import { saveBudgetAction } from "@/modules/budget/actions";
import { categoryLabels, formatAmount, inputAmount, parseAmount, type CategoryCode } from "@/modules/budget/plan";
import type { BudgetPlan } from "@/modules/budget/service";
import { planBalance, planBalanceLabel, sumAmounts } from "@/modules/budget/summary";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";

function AmountInput({ field, label, value, saved, hint, error, onChange }: {
  field: string;
  label: string;
  value: string;
  saved?: string;
  /** What the limit has to cover, e.g. recurring bills. */
  hint?: { text: string; over: boolean };
  error?: string;
  onChange: (field: string, value: string) => void;
}) {
  const errorId = `plan-error-${field}`;
  const hintId = `plan-hint-${field}`;
  return (
    <label className="budget-input">
      <span>{label}{saved !== undefined && <small>Zapisano {saved} zł</small>}
        {hint && <small id={hintId} className={hint.over ? "bill-overdue" : undefined}>{hint.text}</small>}</span>
      <input name={field} inputMode="decimal" maxLength={15} required
        value={value} onChange={(event) => onChange(field, event.target.value)}
        aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={[error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined} />
      {error && <span id={errorId} className="form-error budget-field-error">{error}</span>}
    </label>
  );
}

export function BudgetForm({ userId, householdId, month, plan, plannedSavings, bills = {} }: {
  userId: string;
  householdId: string;
  month: string;
  plan: Pick<BudgetPlan, "revision" | "limits" | "contributions" | "formerContributions">;
  plannedSavings: bigint;
  /** What the month's recurring bills take of each category. */
  bills?: Partial<Record<CategoryCode, bigint>>;
}) {
  const [state, action, pending] = useActionState(saveBudgetAction, {});
  const { values, save } = useFormDraft("plan", userId, householdId, month);
  const formRef = useFieldErrorFocus(state.fieldErrors, pending);
  const [reviewedConflict, setReviewedConflict] = useState<typeof state>();
  const contributionFields = plan.contributions.map(({ userId: participantId, name, amount }) => ({
    field: `contribution:${participantId}`, label: name, amount,
  }));
  const limitFields = plan.limits.map(({ category, amount }) => ({
    field: `limit:${category}`, label: categoryLabels[category], amount, billsMinor: bills[category],
  }));
  const savedValues = Object.fromEntries([...contributionFields, ...limitFields].map(({ field, amount }) => [field, inputAmount(amount)]));
  const hasChanges = Object.keys(savedValues).some((field) => values[field] !== undefined);
  const needsReview = (values.revision !== undefined && values.revision !== String(plan.revision))
    || (state.conflict && reviewedConflict !== state);
  const contributionAmounts = [
    ...contributionFields.map(({ field }) => parseAmount(values[field] ?? savedValues[field])),
    ...plan.formerContributions.map(({ plannedMinor }) => plannedMinor),
  ];
  const limitAmounts = limitFields.map(({ field }) => parseAmount(values[field] ?? savedValues[field]));
  const contributions = sumAmounts(contributionAmounts);
  const limits = sumAmounts(limitAmounts);
  const margin = planBalance({ contributions: contributionAmounts, limits: limitAmounts, plannedSavings });
  const marginLabel = planBalanceLabel(margin);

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

  function billsHint(billsMinor: bigint | undefined, limit: bigint | null) {
    if (!billsMinor) return undefined;
    // An empty limit is a plan not made yet, not one that is too small.
    const missing = limit !== null && limit > 0n ? billsMinor - limit : 0n;
    return { text: `Stałe opłaty: ${formatAmount(billsMinor)}${missing > 0n ? `, o ${formatAmount(missing)} ponad limit` : ""}`, over: missing > 0n };
  }

  function renderAmountInput({ field, label, billsMinor }: { field: string; label: string; billsMinor?: bigint }) {
    const value = values[field] ?? savedValues[field];
    return <AmountInput key={field} field={field} label={label} value={value} onChange={change} hint={billsHint(billsMinor, parseAmount(value))}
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
          {contributionFields.map((item) => renderAmountInput(item))}
          {plan.formerContributions.map(({ participantUserId, participantName, plannedMinor }) => (
            <p className="budget-former" key={participantUserId}>
              <span>{participantName} <small>były domownik</small></span>
              <span>{formatAmount(plannedMinor)}</span>
            </p>
          ))}
        </fieldset>
        <fieldset disabled={pending}>
          <legend>Limity kategorii</legend>
          {limitFields.map((item) => renderAmountInput(item))}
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
