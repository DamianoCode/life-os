"use client";

import { useActionState, useId, useState } from "react";
import { FormMessage } from "@/app/forms";
import { adjustExpenseAction } from "@/modules/budget/expense-adjustment-action";
import { formatAmount, parseAmount } from "@/modules/budget/plan";
import { useFieldErrorFocus } from "./form-draft";

type AdjustmentState = Awaited<ReturnType<typeof adjustExpenseAction>>;
type AdjustmentField = "amount" | "date" | "reason";

export function ExpenseAdjustmentForm({
  householdId, expenseId, title, expenseDate, payerName, remainingMinor, canRefund, canCancel, today, refundKey, cancelKey,
}: {
  householdId: string;
  expenseId: string;
  title: string;
  expenseDate: string;
  payerName: string | null;
  remainingMinor: bigint;
  canRefund: boolean;
  canCancel: boolean;
  today: string;
  refundKey: string;
  cancelKey: string;
}) {
  const id = useId();
  const [refundState, refundAction, refundPending] = useActionState(adjustExpenseAction, { requestKey: refundKey });
  const [cancelState, cancelAction, cancelPending] = useActionState(adjustExpenseAction, { requestKey: cancelKey });
  const emptyRefund = { amount: "", date: today };
  const [refund, setRefund] = useState(emptyRefund);
  const [reason, setReason] = useState("");
  const [seenRefund, setSeenRefund] = useState<AdjustmentState>(refundState);
  const [seenCancel, setSeenCancel] = useState<AdjustmentState>(cancelState);
  const [refundReset, setRefundReset] = useState<AdjustmentState>();
  const [cancelReset, setCancelReset] = useState<AdjustmentState>();
  const refundFormRef = useFieldErrorFocus(refundState.fieldErrors, refundPending);
  const cancelFormRef = useFieldErrorFocus(cancelState.fieldErrors, cancelPending);

  // Clear the fields only after a confirmed save; errors keep what the person submitted.
  if (seenRefund !== refundState) {
    setSeenRefund(refundState);
    if (refundState.notice) setRefund(emptyRefund);
  }
  if (seenCancel !== cancelState) {
    setSeenCancel(cancelState);
    if (cancelState.notice) setReason("");
  }

  const refundConflict = refundState.conflict && refundReset !== refundState;
  const cancelConflict = cancelState.conflict && cancelReset !== cancelState;
  const typedAmount = parseAmount(refund.amount);
  const amountError = typedAmount !== null && typedAmount > 0n && typedAmount <= remainingMinor
    ? undefined : refundState.fieldErrors?.amount;
  const source = payerName === null
    ? "Zakup opłacono ze wspólnej puli, więc zwrot wraca do puli."
    : `Zakup opłacił(a) prywatnie ${payerName}, więc zwrot należy się tej osobie.`;

  function describedBy(...ids: (string | false | undefined)[]) {
    return ids.filter(Boolean).join(" ") || undefined;
  }

  function error(field: AdjustmentField, message: string | undefined) {
    return message && <span id={`${id}-${field}-error`} className="form-error expense-field-error">{message}</span>;
  }

  return (
    <div className="expense-actions">
      {canRefund ? (
        <details className="expense-entry">
          <summary className="quiet">Zarejestruj zwrot</summary>
          <form ref={refundFormRef} className="form-panel field-stack" action={refundAction} aria-label={`Zwrot za zakup: ${title}`}>
            <input type="hidden" name="householdId" value={householdId} />
            <input type="hidden" name="expenseId" value={expenseId} />
            <input type="hidden" name="requestKey" value={refundState.requestKey} />
            <input type="hidden" name="kind" value="refund" />
            <p className="expense-hint">{source}</p>
            <fieldset className="field-stack expense-fields" disabled={refundPending}>
              <label>Kwota zwrotu w PLN
                <input name="amount" inputMode="decimal" maxLength={15} required value={refund.amount}
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={describedBy(`${id}-amount-hint`, amountError && `${id}-amount-error`)}
                  onChange={(event) => setRefund({ ...refund, amount: event.target.value })} />
                <small id={`${id}-amount-hint`} className="expense-field-hint">Do zwrotu pozostaje {formatAmount(remainingMinor)}.</small>
                {error("amount", amountError)}
              </label>
              <label>Data zwrotu
                <input name="date" type="date" min={expenseDate} max={today} required value={refund.date}
                  aria-invalid={refundState.fieldErrors?.date ? true : undefined}
                  aria-describedby={describedBy(`${id}-date-hint`, refundState.fieldErrors?.date && `${id}-date-error`)}
                  onChange={(event) => setRefund({ ...refund, date: event.target.value })} />
                <small id={`${id}-date-hint`} className="expense-field-hint">Zwrot zmniejszy wydatki netto w miesiącu tej daty.</small>
                {error("date", refundState.fieldErrors?.date)}
              </label>
            </fieldset>
            <FormMessage state={refundState} />
            {refundConflict && (
              <>
                <p className="form-error" role="alert">Ten zwrot został już zapisany z innymi danymi. Sprawdź historię zakupu przed kolejnym zwrotem.</p>
                <button type="button" className="secondary" onClick={() => {
                  setRefund(emptyRefund);
                  setRefundReset(refundState);
                }}>Rozpocznij nowy zwrot</button>
              </>
            )}
            <button className="primary" disabled={refundPending || refundConflict}>{refundPending ? "Zapisywanie…" : "Zapisz zwrot"}</button>
          </form>
        </details>
      ) : <FormMessage state={refundState} />}

      {canCancel ? (
        <details className="expense-entry">
          <summary className="quiet">Anuluj błędny wpis</summary>
          <form ref={cancelFormRef} className="form-panel field-stack" action={cancelAction} aria-label={`Anulowanie wpisu: ${title}`}>
            <input type="hidden" name="householdId" value={householdId} />
            <input type="hidden" name="expenseId" value={expenseId} />
            <input type="hidden" name="requestKey" value={cancelState.requestKey} />
            <input type="hidden" name="kind" value="cancellation" />
            <p className="expense-hint">
              Użyj, gdy zakupu nie było albo zapisano go dwa razy. Wpis zostanie w historii z powodem anulowania, a jego kwota przestanie obciążać budżet. Tej zmiany nie można cofnąć.
            </p>
            <fieldset className="field-stack expense-fields" disabled={cancelPending}>
              <label>Powód anulowania
                <input name="reason" maxLength={160} required value={reason}
                  aria-invalid={cancelState.fieldErrors?.reason ? true : undefined}
                  aria-describedby={describedBy(`${id}-reason-hint`, cancelState.fieldErrors?.reason && `${id}-reason-error`)}
                  onChange={(event) => setReason(event.target.value)} />
                <small id={`${id}-reason-hint`} className="expense-field-hint">Wpisanie powodu potwierdza anulowanie, np. „Zakup zapisany dwa razy”.</small>
                {error("reason", cancelState.fieldErrors?.reason)}
              </label>
            </fieldset>
            <FormMessage state={cancelState} />
            {cancelConflict && (
              <>
                <p className="form-error" role="alert">Ten wpis zmienił się w międzyczasie. Sprawdź historię zakupu, zanim spróbujesz ponownie.</p>
                <button type="button" className="secondary" onClick={() => {
                  setReason("");
                  setCancelReset(cancelState);
                }}>Zacznij od nowa</button>
              </>
            )}
            <button className="primary" disabled={cancelPending || cancelConflict}>{cancelPending ? "Zapisywanie…" : "Potwierdź anulowanie"}</button>
          </form>
        </details>
      ) : <FormMessage state={cancelState} />}
    </div>
  );
}
