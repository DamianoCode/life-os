"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { countedInPackages, type PackageSize } from "@/modules/kitchen/amounts";
import { transferSuggestion, type TransferSuggestion } from "@/modules/kitchen/transfer-suggestion";
import { ingredientUnits, unitLabels, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import type { PantryTransferState } from "@/modules/pantry/actions";
import { pantryLocations } from "@/modules/pantry/vocabulary";
import { packageField, PackageFields, type PackageFieldValue } from "../_pantry/package-fields";
import { pantryLocationLabels, quantityField } from "../_pantry/pantry-text";
import { plural } from "../_recipes/recipe-text";
import type { ShoppingRowData } from "./shopping-row";

type Row = { include: boolean; quantity: string; unit: string; size: PackageFieldValue; expiresOn: string; location: string };

/** Starts from what was bought: the receipt's amount, else the list's, else 1 (`transferSuggestion`); packages as big as last time. */
function rowFor(item: ShoppingRowData, { quantity, unit }: TransferSuggestion, size?: PackageSize): Row {
  return { include: true, quantity: quantityField(quantity), unit: unit ?? "", size: packageField(size), expiresOn: "", location: item.pantryLocation };
}

const countLabel = (count: number) => `${count} ${plural(count, "pozycję", "pozycje", "pozycji")}`;

/**
 * "Przenieś do zapasów": the bought items not yet in the pantry, each with a checkbox (on), the quantity actually
 * bought (from the receipt when a "Z paragonu" save remembered it, with "z paragonu" next to the name), its unit, an optional expiry date and the place it goes to (guessed from the name). Nothing reaches the
 * pantry without this form. Named fields per row, so without JavaScript it submits the defaults as they stand.
 * The same drawer / bottom sheet as "Dodaj do listy zakupów"; the action state lives in the list, because after a
 * transfer there may be nothing left to offer and the sheet with its trigger disappears.
 */
export function PantryTransferSheet({ householdId, items, packages = {}, state, action, pending, fresh, waiting, onOpen }: {
  householdId: string;
  /** Bought and not yet transferred. */
  items: readonly ShoppingRowData[];
  /** The package size each product had last, by item id: filled in, to be corrected. */
  packages?: Readonly<Record<string, PackageSize>>;
  state: PantryTransferState;
  action: (form: FormData) => void;
  pending: boolean;
  /** The state belongs to this visit of the sheet (not an answer seen before it was reopened). */
  fresh: boolean;
  /** Why nothing can be moved yet: ticks still on their way to the server (`waitingReason`). */
  waiting?: string;
  onOpen: () => void;
}) {
  const [rows, setRows] = useState<Record<string, Row>>({});
  const sheetRef = useRef<HTMLDetailsElement>(null);

  // A refused transfer: the rows someone changed meanwhile start again from what the list says now.
  useEffect(() => {
    const stale = state.stale;
    if (!fresh || !stale?.length) return;
    setRows((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !stale.includes(id))));
  }, [state, fresh]);

  useLayoutEffect(() => {
    // React resets the form after every answer, also a refusal: selects and checkboxes would show (and send) their first
    // state while React still holds the chosen one. As in `ExpenseForm`.
    for (const field of sheetRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-controlled]") ?? []) {
      const value = field.dataset.controlled ?? "";
      if (field.type === "checkbox") field.checked = value === "true";
      else field.value = value;
    }
  }, [state]);

  // Once per item and render of the list: the field values and the note come from the same suggestion.
  const suggestions = useMemo(() => new Map(items.map((item) => [item.id, transferSuggestion(item)])), [items]);
  const suggestion = (item: ShoppingRowData) => suggestions.get(item.id) ?? transferSuggestion(item);
  const row = (item: ShoppingRowData) => rows[item.id] ?? rowFor(item, suggestion(item), packages[item.id]);
  const chosen = items.filter((item) => row(item).include);

  function update(item: ShoppingRowData, change: Partial<Row>) {
    setRows((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? rowFor(item, suggestion(item), packages[item.id])), ...change } }));
  }

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet list-sheet transfer-sheet" data-pantry-transfer onKeyDown={(event) => {
      if (event.key === "Escape" && sheetRef.current?.open) {
        event.preventDefault();
        close();
      }
    }}>
      <summary className="secondary list-sheet-button" onClick={() => {
        // Each opening starts from what the list says now.
        if (sheetRef.current?.open) return;
        setRows({});
        onOpen();
      }}>
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3.5h8M7.5 3.5v2.2h9V3.5M6.5 5.7h11a1 1 0 0 1 1 1v12.8a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5V6.7a1 1 0 0 1 1-1zM12 10v6.5M9 13.5l3 3 3-3" />
        </svg>
        Przenieś do zapasów
      </summary>
      <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
      <form className="form-panel field-stack list-sheet-form" action={action} aria-label="Przenieś do zapasów">
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Do zapasów</h2>
          <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
        </div>
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="requestKey" value={state.requestKey} />
        <p className="transfer-sheet-intro">Popraw ilość, jeśli kupiono inaczej. Termin jest opcjonalny.</p>
        <ul className="list-sheet-rows" aria-label="Kupione do przeniesienia">
          {items.map((item) => {
            const current = row(item);
            const off = !current.include;
            const { note } = suggestion(item);
            return (
              <li key={item.id} className="list-sheet-row transfer-row" data-skipped={off || undefined}>
                {/* The version this row's suggestion came from: changed meanwhile, the transfer is refused. */}
                <input type="hidden" name={`ver_${item.id}`} value={item.updatedAt} />
                <label className="list-sheet-include">
                  <input type="checkbox" name={`sel_${item.id}`} checked={current.include} data-controlled={String(current.include)}
                    onChange={(event) => update(item, { include: event.target.checked })} />
                  <span className="sr-only">Przenieś: {item.name}</span>
                </label>
                <div className="list-sheet-fields">
                  <span className="transfer-row-name">
                    {item.name}
                    {note && <span className="transfer-row-listed">{note}</span>}
                  </span>
                  <div className="transfer-row-fields">
                    <label>Ilość
                      <input name={`q_${item.id}`} inputMode="decimal" maxLength={12} autoComplete="off" required={!off} disabled={off}
                        aria-label={`Ilość: ${item.name}`} value={current.quantity} data-controlled={current.quantity}
                        onChange={(event) => update(item, { quantity: event.target.value })} />
                    </label>
                    <label>Jednostka
                      <select name={`unit_${item.id}`} aria-label={`Jednostka: ${item.name}`} disabled={off} value={current.unit} data-controlled={current.unit}
                        onChange={(event) => update(item, { unit: event.target.value })}>
                        <option value="">bez jednostki</option>
                        {ingredientUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
                      </select>
                    </label>
                    {countedInPackages((current.unit || null) as IngredientUnit | null) && (
                      <PackageFields names={{ quantity: `pq_${item.id}`, unit: `pu_${item.id}` }} product={item.name} disabled={off}
                        value={current.size} onChange={(size) => update(item, { size })} suggestion={packages[item.id]} />
                    )}
                    <label>Termin <span className="optional">(opcjonalnie)</span>
                      <input type="date" name={`exp_${item.id}`} aria-label={`Termin: ${item.name}`} disabled={off} value={current.expiresOn} data-controlled={current.expiresOn}
                        onChange={(event) => update(item, { expiresOn: event.target.value })} />
                    </label>
                    <label>Miejsce
                      <select name={`loc_${item.id}`} aria-label={`Miejsce: ${item.name}`} disabled={off} value={current.location} data-controlled={current.location}
                        onChange={(event) => update(item, { location: event.target.value })}>
                        {pantryLocations.map((location) => <option key={location} value={location}>{pantryLocationLabels[location]}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {fresh && state.error && <FormMessage state={{ error: state.error }} />}
        {waiting && <p id="transfer-waiting" className="expense-hint">{waiting}</p>}
        <button className="primary" disabled={pending || chosen.length === 0 || Boolean(waiting)} aria-describedby={waiting ? "transfer-waiting" : undefined}>
          {pending ? "Przenoszenie…" : chosen.length === 0 ? "Zaznacz pozycje" : `Przenieś ${countLabel(chosen.length)}`}
        </button>
      </form>
    </details>
  );
}
