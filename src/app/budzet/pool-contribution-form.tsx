"use client";

import { useActionState, useEffect, useState } from "react";
import { FormMessage } from "@/app/forms";
import { lastDayOfMonth } from "@/modules/budget/plan";
import { addPoolContributionAction } from "@/modules/budget/pool-action";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";

type ContributionField = "amount" | "contributionDate" | "contributorId";

export function PoolContributionForm({ householdId, month, today, requestKey, currentUserId, members }: {
  householdId: string;
  month: string;
  today: string;
  requestKey: string;
  currentUserId: string;
  members: { userId: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(addPoolContributionAction, { requestKey });
  const [resetConflict, setResetConflict] = useState<typeof state>();
  const { values, save } = useFormDraft("pool-contribution", currentUserId, householdId, month);
  const formRef = useFieldErrorFocus(state.fieldErrors, pending);
  const currentMonth = today.startsWith(month);
  const defaults = { amount: "", contributionDate: currentMonth ? today : "", contributorId: currentUserId };
  const draftRequestKey = values.requestKey ?? state.requestKey;
  const hasChanges = Object.keys(defaults).some((field) => values[field] !== undefined);
  const hasConflict = state.conflict && resetConflict !== state;

  useEffect(() => {
    if (state.notice) save({});
  }, [state, save]);

  function fieldProps(field: ContributionField) {
    const value = values[field] ?? defaults[field];
    const message = state.fieldErrors?.[field];
    return {
      name: field,
      value: field === "contributorId" && !members.some(({ userId }) => userId === value) ? "" : value,
      required: true,
      "aria-invalid": message ? true as const : undefined,
      "aria-describedby": message ? `pool-error-${field}` : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const next = { ...values, requestKey: draftRequestKey, [field]: event.target.value };
        if (event.target.value === defaults[field]) delete next[field];
        save(Object.keys(defaults).some((name) => next[name] !== undefined) ? next : {});
      },
    };
  }

  function fieldError(field: ContributionField) {
    const message = state.fieldErrors?.[field];
    return message && <span id={`pool-error-${field}`} className="form-error expense-field-error">{message}</span>;
  }

  return (
    <details className="expense-entry">
      <summary className="secondary">
        {hasChanges ? <><span className="expense-draft-closed">Wróć do szkicu wpłaty</span><span className="expense-draft-open">Szkic wpłaty</span></> : "Dodaj wpłatę"}
      </summary>
      <form ref={formRef} className="form-panel field-stack" action={action} aria-label="Dodaj wpłatę do puli">
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="requestKey" value={draftRequestKey} />
        <fieldset className="field-stack expense-fields" disabled={pending}>
          <label>Kwota wpłaty w PLN
            <input inputMode="decimal" maxLength={15} {...fieldProps("amount")} />
            {fieldError("amount")}
          </label>
          <label>Data wpłaty
            <input type="date" min={`${month}-01`} max={currentMonth ? today : lastDayOfMonth(month)} {...fieldProps("contributionDate")} />
            {fieldError("contributionDate")}
          </label>
          <label>Wpłacający
            <select key={members.map(({ userId }) => userId).join(",")} {...fieldProps("contributorId")}>
              <option value="">Wybierz domownika</option>
              {members.map(({ userId, name }) => (
                <option key={userId} value={userId}>{name}{userId === currentUserId ? " (Ty)" : ""}</option>
              ))}
            </select>
            {fieldError("contributorId")}
          </label>
        </fieldset>
        <FormMessage state={hasChanges ? { error: state.error } : state} />
        {hasConflict && (
          <>
            <p className="form-error" role="alert">Wpłata została już zapisana z innymi danymi. Przed kolejną wpłatą sprawdź saldo puli.</p>
            <button type="button" className="secondary" onClick={() => {
              save({});
              setResetConflict(state);
            }}>Rozpocznij nową wpłatę</button>
          </>
        )}
        <button className="primary" disabled={pending || hasConflict}>{pending ? "Zapisywanie…" : "Zapisz wpłatę"}</button>
      </form>
    </details>
  );
}
