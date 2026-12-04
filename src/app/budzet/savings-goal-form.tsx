"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { formatAmount, inputAmount } from "@/modules/budget/plan";
import { saveSavingsAction } from "@/modules/budget/savings-action";
import { useFieldErrorFocus } from "./form-draft";

const labels = {
  create: { open: "Dodaj cel", amount: "Kwota docelowa w PLN", submit: "Utwórz cel" },
  plan: { open: "Zaplanuj odłożenie", amount: "Plan odkładania w PLN", submit: "Zapisz plan odkładania" },
  move: { open: "Odłóż na cel", amount: "Kwota rezerwacji w PLN", submit: "Zapisz rezerwację" },
};

type FormScope =
  | { kind: "create" }
  | { kind: "plan"; goalId: string; month: string; plannedMinor: bigint }
  | { kind: "move"; goalId: string; reservedMinor: bigint; availableMinor: bigint };

export function SavingsGoalForm({ householdId, requestKey, scope }: {
  householdId: string;
  requestKey: string;
  scope: FormScope;
}) {
  const { kind } = scope;
  const fields = labels[kind];
  const plannedMinor = kind === "plan" ? scope.plannedMinor : 0n;
  const [state, action, pending] = useActionState(saveSavingsAction, { requestKey });
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState<string>();
  const [expectedMinor, setExpectedMinor] = useState<bigint>();
  const [operation, setOperation] = useState<"reserve" | "release">("reserve");
  const [reviewed, setReviewed] = useState<typeof state>();
  const [dismissed, setDismissed] = useState<typeof state>();
  const ref = useFieldErrorFocus(dismissed === state ? undefined : state.fieldErrors, pending);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const id = useId();
  const needsReview = state.conflict && reviewed !== state;
  const displayedAmount = amount ?? (kind === "plan" ? inputAmount(plannedMinor) : "");
  const titleError = dismissed === state ? undefined : state.fieldErrors?.title;
  const amountError = dismissed === state ? undefined : state.fieldErrors?.amount;

  useEffect(() => {
    if (!state.notice) return;
    setTitle("");
    setAmount(undefined);
    setExpectedMinor(undefined);
    if (kind === "create" && disclosure.current) {
      disclosure.current.open = false;
      disclosure.current.querySelector("summary")?.focus({ preventScroll: true });
    }
  }, [kind, state]);

  return (
    <>
      <details className="expense-entry" ref={disclosure}>
        <summary className={kind === "move" ? "primary" : "secondary"}>{fields.open}</summary>
        <form ref={ref} action={action} aria-label={fields.open} className="form-panel field-stack">
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="kind" value={kind === "move" ? operation : kind} />
          {kind !== "create" && <input type="hidden" name="goalId" value={scope.goalId} />}
          {kind === "plan" && <>
            <input type="hidden" name="month" value={scope.month} />
            <input type="hidden" name="expectedMinor" value={String(expectedMinor ?? plannedMinor)} />
          </>}
          <fieldset className="field-stack expense-fields" disabled={pending}>
            {kind === "create" && (
              <label>Nazwa celu
                <input name="title" value={title} onChange={(event) => {
                  setTitle(event.target.value);
                  setDismissed(state);
                }} maxLength={160} required aria-invalid={titleError ? true : undefined} aria-describedby={titleError ? `${id}-title` : undefined} />
                {titleError && <span id={`${id}-title`} className="form-error expense-field-error">{titleError}</span>}
              </label>
            )}
            {kind === "move" && (
              <label>Operacja
                <select value={operation} onChange={(event) => {
                  setOperation(event.target.value === "release" ? "release" : "reserve");
                  setDismissed(state);
                }}>
                  <option value="reserve">Zarezerwuj ze wspólnej puli</option>
                  <option value="release">Zwolnij rezerwację</option>
                </select>
              </label>
            )}
            <label>{fields.amount}
              <input name="amount" value={displayedAmount} onChange={(event) => {
                setAmount(event.target.value);
                if (kind === "plan") setExpectedMinor(expectedMinor ?? plannedMinor);
                setDismissed(state);
              }} inputMode="decimal" maxLength={15} required aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? `${id}-amount` : kind === "move" ? `${id}-available` : undefined} />
              {amountError && <span id={`${id}-amount`} className="form-error expense-field-error">{amountError}</span>}
            </label>
            {kind === "move" && <p id={`${id}-available`} className="expense-hint">
              {operation === "reserve"
                ? `Dostępne w puli: ${formatAmount(scope.availableMinor)}.`
                : `Możesz zwolnić do ${formatAmount(scope.reservedMinor)}.`}
            </p>}
          </fieldset>
          <FormMessage state={dismissed !== state || needsReview ? { ...state, notice: kind === "create" ? undefined : state.notice } : {}} />
          {needsReview && <button className="secondary" type="button" disabled={pending} onClick={() => {
            setReviewed(state);
            setDismissed(state);
            setExpectedMinor(undefined);
            setAmount(undefined);
          }}>Wczytaj zapisany plan ({formatAmount(plannedMinor)})</button>}
          <button className="primary" disabled={pending || needsReview}>
            {pending ? "Zapisywanie…" : operation === "release" ? "Zwolnij rezerwację" : fields.submit}
          </button>
        </form>
      </details>
      {kind === "create" && state.notice && dismissed !== state && <FormMessage state={state} />}
    </>
  );
}
