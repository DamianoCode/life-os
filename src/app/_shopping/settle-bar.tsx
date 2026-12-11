"use client";

import { useState } from "react";
import { ExpenseForm } from "@/app/budzet/expense-form";
import { CategoryChip } from "@/app/icons";
import type { SavingsGoal } from "@/modules/budget/savings";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import type { ExpenseState } from "@/modules/budget/expense-input";
import { settlementChoiceValue, settlementMaxItems, skippedOnOffer, unsettledLabel } from "@/modules/kitchen/settlement";
import { shoppingCategory, shoppingReceipt } from "./shopping-receipt";
import type { ShoppingRowData } from "./shopping-row";

export type ExpenseContext = {
  householdId: string;
  month: string;
  today: string;
  requestKey: string;
  currentUserId: string;
  payers: { userId: string; name: string }[];
  goals: SavingsGoal[];
  availableMinor: bigint;
  /** "Ze zdjęcia" in the sheet when the server has a receipt reader (`receiptFormOptions()`). */
  receipt: { pdf: boolean } | null;
};

/** The id of the bar; "Wyczyść kupione" opens its sheet from the confirmation. */
export const settleBarId = "shopping-settle";

/**
 * The bar above the list while some bought items have no expense ("3 kupione bez wydatku · Zapisz wydatek"), and
 * its sheet: the "Dodaj wydatek" form with Żywność and "Zakupy spożywcze" prefilled, plus the bought items without
 * an expense, all ticked. Saving records the expense and settles the ticked items in one go
 * (`settleShoppingExpenseAction`); the rest stays for the next expense. The draft lives only in this sheet.
 *
 * `items` may be empty while the sheet is open (all settled just now): the list keeps it mounted until it closes,
 * so the saved notice stays in view. The action state belongs to the list, which also shows the answer when the sheet
 * is closed (`settleShoppingExpenseAction`).
 */
export function SettleBar({ items, expense, actionState, onOpenChange }: {
  /** Bought and without an expense. */
  items: readonly ShoppingRowData[];
  expense: ExpenseContext;
  actionState: readonly [ExpenseState, (form: FormData) => void, boolean];
  onOpenChange: (open: boolean) => void;
}) {
  // Items left out of this expense (`skippedOnOffer`): they stay out when a refused save changes the offer, and
  // everything starts ticked again only when the sheet opens or after a save.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const skippedIds = skippedOnOffer(skipped, items.map(({ id }) => id));
  const chosen = items.filter(({ id }) => !skippedIds.has(id));

  function choose(id: string, include: boolean) {
    const ids = new Set(skippedIds);
    if (include) ids.delete(id);
    else ids.add(id);
    setSkipped(ids);
  }

  const blocked = items.length === 0
    ? "Wszystkie kupione pozycje mają już wydatek."
    : chosen.length === 0 ? "Zaznacz co najmniej jedną pozycję, której dotyczy wydatek."
    : chosen.length > settlementMaxItems
      ? `Zaznaczono ${chosen.length} pozycji, a jeden wydatek rozlicza najwyżej ${settlementMaxItems}. Odznacz część i zapisz resztę osobnym wydatkiem.`
      : undefined;

  return (
    <section id={settleBarId} className="panel shopping-settle" aria-label="Kupione bez wydatku">
      <CategoryChip category="food" />
      <p className="shopping-settle-text">{items.length > 0 ? unsettledLabel(items.length) : "Wszystko kupione ma wydatek"}</p>
      <ExpenseForm householdId={expense.householdId} month={expense.month} today={expense.today} requestKey={expense.requestKey}
        payers={expense.payers} currentUserId={expense.currentUserId} goals={expense.goals} availableMinor={expense.availableMinor}
        defaultCategory={shoppingCategory} defaultTitle="Zakupy spożywcze" draftScope="shopping"
        receipt={expense.receipt} adaptReceipt={shoppingReceipt}
        actionState={actionState} onSaved={() => setSkipped(new Set())}
        openLabel="Zapisz wydatek" heading="Wydatek za zakupy" blocked={blocked}
        onOpenChange={(open) => {
          // Each opening starts from what the list says now.
          if (open) setSkipped(new Set());
          onOpenChange(open);
        }}>
        <legend>Pozycje w tym wydatku</legend>
        {items.length > 0 && (
          <ul className="settle-items" aria-label="Kupione bez wydatku do rozliczenia">
            {items.map((item) => {
              const amount = formatQuantity(item.quantity, item.unit);
              return (
                <li key={item.id}>
                  <label className="settle-item">
                    <input type="checkbox" name="item" value={settlementChoiceValue({ id: item.id, checkedAt: item.checkedAt ?? "" })} checked={!skippedIds.has(item.id)}
                      data-controlled={String(!skippedIds.has(item.id))}
                      onChange={(event) => choose(item.id, event.target.checked)} />
                    <span className="settle-item-name">{item.name}</span>
                    {amount && <>{" "}<span className="settle-item-amount">{amount}</span></>}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </ExpenseForm>
    </section>
  );
}
