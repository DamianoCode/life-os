"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/app/forms";
import { addExpenseAction } from "@/modules/budget/expense-action";
import { categoryCodes, categoryLabels } from "@/modules/budget/plan";

type Payer = { userId: string; name: string };
type DateRange = { first: string; last: string; initial: string };

function ExpenseFields({ dates, payers, currentUserId, pending }: {
  dates: DateRange; payers: Payer[]; currentUserId: string; pending: boolean;
}) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [payer, setPayer] = useState(currentUserId);
  const [expenseDate, setExpenseDate] = useState(dates.initial);
  const selectedPayer = payers.some(({ userId }) => userId === payer) ? payer : "";
  return (
    <fieldset className="field-stack expense-fields" disabled={pending}>
      <label>Opis wydatku<input name="title" maxLength={160} required value={title}
        onChange={(event) => setTitle(event.target.value)} /></label>
      <label>Kwota w PLN<input name="amount" inputMode="decimal" maxLength={15} required value={amount}
        onChange={(event) => setAmount(event.target.value)} /></label>
      <label>Kategoria<select name="category" required value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="" disabled>Wybierz kategorię</option>
        {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
      </select></label>
      <label>Data zakupu<input name="expenseDate" type="date" min={dates.first} max={dates.last}
        required value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} /></label>
      <label>Płatnik<select key={payers.map(({ userId }) => userId).join(",")} name="payerId" required
        value={selectedPayer} onChange={(event) => setPayer(event.target.value)}>
        <option value="">Wybierz płatnika</option>
        {payers.map(({ userId, name }) => (
          <option key={userId} value={userId}>{name}{userId === currentUserId ? " (Ty)" : ""}</option>
        ))}
      </select></label>
    </fieldset>
  );
}

export function ExpenseForm({ householdId, month, requestKey, payers, currentUserId, today }: {
  householdId: string; month: string; requestKey: string; payers: Payer[]; currentUserId: string; today: string;
}) {
  const [state, action, pending] = useActionState(addExpenseAction, { requestKey });
  const current = today.startsWith(month);
  const [year, monthNumber] = month.split("-").map(Number);
  const endDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dates = { first: `${month}-01`, last: current ? today : `${month}-${endDay}`, initial: current ? today : "" };

  return (
    <section className="form-panel expense-entry">
      <h2>Dodaj wydatek</h2>
      <p className="expense-hint">Zakup na potrzeby domu opłacony prywatnie przez domownika.</p>
      <form className="field-stack" action={action} aria-label="Dodaj wydatek">
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="requestKey" value={state.requestKey} />
        <ExpenseFields key={state.requestKey} dates={dates} payers={payers} currentUserId={currentUserId} pending={pending} />
        <FormMessage state={state} />
        <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz wydatek"}</button>
      </form>
    </section>
  );
}
