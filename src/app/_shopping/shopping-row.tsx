"use client";

import { useActionState, useEffect } from "react";
import { FormMessage } from "@/app/forms";
import { formatAmount } from "@/modules/budget/plan";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import { deleteShoppingItemAction, updateShoppingItemAction } from "@/modules/kitchen/shopping-actions";
import { aisleIds, aisleLabels, ingredientUnits, unitLabels, type AisleId, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import type { PantryLocation } from "@/modules/pantry/vocabulary";

export type ShoppingRowData = {
  id: string;
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** What the receipt said was bought ("Z paragonu"), suggested by "Przenieś do zapasów"; `null` without a receipt. */
  bought: { quantity: number; unit: IngredientUnit | null } | null;
  aisle: AisleId;
  checked: boolean;
  /** ISO timestamp; orders the bought items, latest first. */
  checkedAt: string | null;
  /** ISO timestamp of the last change: the version a receipt's tick-off is checked against (`ToBuyChoice`). */
  updatedAt: string;
  recipeTitle: string | null;
  /** Already moved into the pantry ("w zapasach"); not offered for a transfer again. */
  transferred: boolean;
  /** Where the item would go in the pantry, guessed from its name. */
  pantryLocation: PantryLocation;
  /** Settled with an expense that was not cancelled ("Zapisz wydatek"); not offered for another one. */
  settled: boolean;
  /** The expense it was linked to, as the row shows it; a cancelled one no longer settles the item. */
  expense: { title: string; amountMinor: bigint; cancelled: boolean } | null;
};

/**
 * "Biedronka · zakup 45,20 zł": the purchase amount as saved (refunds do not change it), or "Biedronka · wydatek
 * anulowany" once the budget cancelled it and the item waits for a new expense.
 */
export const settlementLabel = ({ title, amountMinor, cancelled }: { title: string; amountMinor: bigint; cancelled: boolean }) =>
  cancelled ? `${title} · wydatek anulowany` : `${title} · zakup ${formatAmount(amountMinor)}`;

function CheckIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5.5 12.5 4 4 9-9" />
    </svg>
  );
}

/**
 * One item. The whole row is one big button that ticks it off (or back on), sized for a thumb in a shop aisle.
 * The pencil on the right opens the editor under the row; an open editor pauses the auto-refresh.
 */
export function ShoppingRow({ item, open, onOpenChange, onToggle }: {
  item: ShoppingRowData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: (item: ShoppingRowData) => Promise<void>;
}) {
  const amount = formatQuantity(item.quantity, item.unit);
  const panelId = `shopping-item-${item.id}`;
  const inPantry = item.checked && item.transferred;
  const expense = item.checked && item.expense ? settlementLabel(item.expense) : null;

  return (
    <li className="shopping-row" data-checked={item.checked || undefined} data-open={open || undefined}>
      <form action={() => onToggle(item)} className="shopping-row-toggle-form">
        <button className="shopping-row-toggle" aria-pressed={item.checked}
          aria-label={`${item.name}${amount ? `, ${amount}` : ""}${inPantry ? ", w zapasach" : ""}${expense ? `, wydatek: ${expense}` : ""}`}
          aria-describedby={item.recipeTitle ? `${panelId}-recipe` : undefined}>
          <span className="shopping-check" aria-hidden="true"><CheckIcon /></span>
          <span className="shopping-row-text">
            <span className="shopping-row-name">{item.name}</span>
            {inPantry && <span className="shopping-row-pantry">w zapasach</span>}
            {expense && <span className="shopping-row-expense">{expense}</span>}
            {item.recipeTitle && <span id={`${panelId}-recipe`} className="shopping-row-recipe">z przepisu: {item.recipeTitle}</span>}
          </span>
          {amount && <span className="shopping-row-amount">{amount}</span>}
        </button>
      </form>
      <button type="button" className="shopping-row-edit" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={`Edytuj: ${item.name}`} onClick={() => onOpenChange(!open)}>
        <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {open ? <path d="m6 15 6-6 6 6" /> : <path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" />}
        </svg>
      </button>
      {open && <ShoppingRowEditor id={panelId} item={item} onDone={() => onOpenChange(false)} />}
    </li>
  );
}

function ShoppingRowEditor({ id, item, onDone }: { id: string; item: ShoppingRowData; onDone: () => void }) {
  const [state, action, pending] = useActionState(updateShoppingItemAction, {});
  const [deleteState, deleteAction, deleting] = useActionState(deleteShoppingItemAction, {});

  useEffect(() => {
    if (state.notice) onDone();
  }, [state, onDone]);

  return (
    <div id={id} className="shopping-row-panel" data-pause-refresh>
      <form action={action} className="field-stack shopping-edit-form" aria-label={`Edytuj pozycję ${item.name}`}>
        <input type="hidden" name="id" value={item.id} />
        <label className="shopping-edit-name">Nazwa
          <input name="name" maxLength={120} required defaultValue={item.name} />
        </label>
        <label>Ilość <span className="optional">(opcjonalnie)</span>
          <input name="quantity" inputMode="decimal" maxLength={12} autoComplete="off"
            defaultValue={item.quantity === null ? "" : String(item.quantity).replace(".", ",")} />
        </label>
        <label>Jednostka
          <select name="unit" defaultValue={item.unit ?? ""}>
            <option value="">bez jednostki</option>
            {ingredientUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
          </select>
        </label>
        <label className="shopping-edit-aisle">Dział
          <select name="aisle" defaultValue={item.aisle}>
            {aisleIds.map((aisle) => <option key={aisle} value={aisle}>{aisleLabels[aisle]}</option>)}
          </select>
        </label>
        <FormMessage state={state.error ? state : {}} />
        <div className="shopping-edit-actions">
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz"}</button>
          <button type="button" className="quiet" onClick={onDone}>Anuluj</button>
        </div>
      </form>
      <form action={deleteAction} className="shopping-delete">
        <input type="hidden" name="id" value={item.id} />
        <button className="quiet shopping-delete-button" disabled={deleting}>
          <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />
          </svg>
          {deleting ? "Usuwanie…" : "Usuń z listy"}
        </button>
        <FormMessage state={deleteState.error ? deleteState : {}} />
      </form>
    </div>
  );
}
