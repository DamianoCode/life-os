"use client";

import { useEffect, useRef } from "react";
import { FormMessage } from "@/app/forms";
import { formatAmount } from "@/modules/budget/plan";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import { deleteShoppingItemAction, updateShoppingItemAction } from "@/modules/kitchen/shopping-actions";
import { aisleIds, aisleLabels, ingredientUnits, unitLabels, type AisleId, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import type { PantryLocation } from "@/modules/pantry/vocabulary";
import { connectionError, useOnlineAction } from "./use-online-action";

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
  /** The linked expense, also a cancelled one: un-ticking may clear only the link the person saw. */
  expenseId: string | null;
  /** The expense it was linked to, as the row shows it; a cancelled one no longer settles the item. */
  expense: { title: string; amountMinor: bigint; cancelled: boolean } | null;
};

/** A row of the open list. `waiting`: additions on this device that are summed into it. */
export type ShownRow = ShoppingRowData & {
  waiting?: {
    /** The server's row under them; `null` when the whole item only waits here. */
    saved: ShoppingRowData | null;
    added: readonly Pick<ShoppingRowData, "id" | "quantity" | "unit">[];
  };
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
 * Without JavaScript the button posts the row's form (`postCheck`); otherwise `onToggle` takes over.
 * The pencil on the right opens the editor under the row; an open editor pauses the auto-refresh.
 */
export function ShoppingRow({ item, price, open, onOpenChange, onToggle, onRemoveAdded, postCheck }: {
  item: ShownRow;
  /** What it usually costs, in grosze; only on items to buy. */
  price?: bigint;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: (item: ShownRow) => void;
  /** Takes back additions that still wait on this device. */
  onRemoveAdded: (ids: readonly string[]) => void;
  postCheck: (form: FormData) => void;
}) {
  const amount = formatQuantity(item.quantity, item.unit);
  const panelId = `shopping-item-${item.id}`;
  const inPantry = item.checked && item.transferred;
  const expense = item.checked && item.expense ? settlementLabel(item.expense) : null;
  const { waiting } = item;
  const descriptions = [item.recipeTitle && `${panelId}-recipe`, waiting && `${panelId}-waiting`, price && `${panelId}-price`].filter(Boolean).join(" ");

  return (
    <li id={`zakup-${item.id}`} className="shopping-row" data-checked={item.checked || undefined} data-open={open || undefined}>
      <form action={postCheck} className="shopping-row-toggle-form" onSubmit={(event) => {
        event.preventDefault();
        onToggle(item);
      }}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="checked" value={String(!item.checked)} />
        <button className="shopping-row-toggle" aria-pressed={item.checked}
          aria-label={`${item.name}${amount ? `, ${amount}` : ""}${inPantry ? ", w zapasach" : ""}${expense ? `, wydatek: ${expense}` : ""}`}
          aria-describedby={descriptions || undefined}>
          <span className="shopping-check" aria-hidden="true"><CheckIcon /></span>
          <span className="shopping-row-text">
            <span className="shopping-row-name">{item.name}</span>
            {inPantry && <span className="shopping-row-pantry">w zapasach</span>}
            {expense && <span className="shopping-row-expense">{expense}</span>}
            {item.recipeTitle && <span id={`${panelId}-recipe`} className="shopping-row-recipe">z przepisu: {item.recipeTitle}</span>}
            {price && <span id={`${panelId}-price`} className="shopping-row-price">zwykle ok. {formatAmount(price)}</span>}
            {waiting && <span id={`${panelId}-waiting`} className="shopping-row-waiting"><WaitIcon />czeka na wysłanie</span>}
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
      {open && (
        <div id={panelId} className="shopping-row-panel" data-pause-refresh>
          {waiting && <WaitingAdditions item={item} waiting={waiting} onRemove={(ids) => {
            onRemoveAdded(ids);
            onOpenChange(false);
          }} />}
          {/* The server's own amounts: what waits is added to them when it is sent. */}
          {(!waiting || waiting.saved) && <ShoppingRowEditor item={waiting?.saved ?? item} onDone={() => onOpenChange(false)} />}
        </div>
      )}
    </li>
  );
}

function WaitIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
  );
}

function DeleteIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />
    </svg>
  );
}

/** What can be done with an item before it is sent: only taken back, on this device. */
function WaitingAdditions({ item, waiting, onRemove }: {
  item: ShownRow; waiting: NonNullable<ShownRow["waiting"]>; onRemove: (ids: readonly string[]) => void;
}) {
  const amounts = waiting.added.map(({ quantity, unit }) => formatQuantity(quantity, unit)).filter(Boolean).join(" + ");
  return (
    <div className="shopping-waiting" role="group" aria-label={`Czeka na wysłanie: ${item.name}`}>
      <p>{waiting.saved
        ? `Dopisane${amounts ? ` ${amounts}` : ""} czeka na wysłanie.`
        : "Pozycja czeka na wysłanie. Zmienisz ją, gdy wróci połączenie."}</p>
      <button type="button" className="quiet shopping-delete-button" onClick={() => onRemove(waiting.added.map(({ id }) => id))}>
        <DeleteIcon />{waiting.saved ? "Cofnij dopisanie" : "Usuń z listy"}
      </button>
    </div>
  );
}

function ShoppingRowEditor({ item, onDone }: { item: ShoppingRowData; onDone: () => void }) {
  const [state, action, pending] = useOnlineAction(updateShoppingItemAction, {}, () => ({ error: connectionError }));
  const [deleteState, deleteAction, deleting] = useOnlineAction(deleteShoppingItemAction, {}, () => ({ error: connectionError }));
  const formRef = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData>(null);

  useEffect(() => {
    if (state.notice) onDone();
    if (!state.error || !submitted.current) return;
    // React resets the form after every answer; a refused save keeps what was typed.
    for (const [name, value] of submitted.current) {
      const field = formRef.current?.elements.namedItem(name);
      if ((field instanceof HTMLInputElement || field instanceof HTMLSelectElement) && typeof value === "string") field.value = value;
    }
  }, [state, onDone]);

  return (
    <>
      <form ref={formRef} action={action} className="field-stack shopping-edit-form" aria-label={`Edytuj pozycję ${item.name}`}
        onSubmit={(event) => { submitted.current = new FormData(event.currentTarget); }}>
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
          <DeleteIcon />
          {deleting ? "Usuwanie…" : "Usuń z listy"}
        </button>
        <FormMessage state={deleteState.error ? deleteState : {}} />
      </form>
    </>
  );
}
