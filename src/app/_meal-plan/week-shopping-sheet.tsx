"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { addWeekToShoppingAction, type MealPlanShoppingState } from "@/modules/meal-plan/actions";
import type { WeekShoppingSource } from "@/modules/meal-plan/shopping-source";
import { countLabel, useWeekShopping, WeekShoppingRows } from "./week-shopping-rows";

/**
 * "Do listy zakupów" on the week: the planned recipes' ingredients scaled to each entry's servings, merged by the
 * name the household shops by, with the pantry subtracted. Each row has a checkbox, the quantity to buy and its unit;
 * products usually at home and ones the pantry already covers start unticked. The two toggles re-run the same pure
 * proposal as the server (`planWeekShopping`). Named fields per row, so without JavaScript the default proposal
 * (pantry on, already added off) is what gets submitted. The same drawer / bottom sheet as a recipe's
 * "Dodaj do listy zakupów"; the outcome is repeated beside the button, where a page reloaded without JavaScript shows it.
 */
export function WeekShoppingSheet({ householdId, source, entryTitles }: {
  householdId: string;
  source: WeekShoppingSource;
  /** Titles of the week's entries by id, as the board shows them ("z: Zupa krem z dyni, Curry"). */
  entryTitles: Readonly<Record<string, string>>;
}) {
  const [state, action, pending] = useActionState(addWeekToShoppingAction, {});
  const week = useWeekShopping(source);
  const { items, chosen, entryIds, addedCount, allCooked, usePantry, includeAdded, setUsePantry, setIncludeAdded } = week;
  // A message belongs to the visit that produced it; reopening the sheet starts clean.
  const [seenState, setSeenState] = useState<MealPlanShoppingState | null>(null);
  const sheetRef = useRef<HTMLDetailsElement>(null);

  const fresh = state !== seenState;

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  const listLink = <Link href={`/zakupy?dom=${encodeURIComponent(householdId)}`}>Przejdź do listy</Link>;
  const outcome = state.notice
    ? <p role="status" className="form-notice list-sheet-notice">{state.notice} {listLink}</p>
    : <FormMessage state={state} />;

  return (
    <>
      <details ref={sheetRef} className="expense-entry expense-sheet list-sheet week-list-sheet" data-week-shopping onKeyDown={(event) => {
        if (event.key === "Escape" && sheetRef.current?.open) {
          event.preventDefault();
          close();
        }
      }}>
        <summary className="secondary list-sheet-button" onClick={() => {
          // Each opening starts from the default proposal for what the week holds now.
          if (sheetRef.current?.open) return;
          week.reset();
          setSeenState(state);
        }}>
          <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.5 9h15l-1.3 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3zM8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M12 12.5v4M10 14.5h4" />
          </svg>
          Do listy zakupów
        </summary>
        <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
        <form className="form-panel field-stack list-sheet-form week-list-form" action={action} aria-label="Tydzień do listy zakupów">
          <div className="sheet-header">
            <span className="sheet-handle" aria-hidden="true" />
            <h2>Tydzień na listę</h2>
            <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
          </div>
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="week" value={source.week} />
          {entryIds.map((id) => <input key={id} type="hidden" name="entry" value={id} />)}
          {source.entries.length === 0 ? (
            <p className="recipe-steps-empty">W tym tygodniu nie ma dań z przepisów. Zaplanuj danie z przepisu, a jego składniki pojawią się tutaj.</p>
          ) : allCooked ? (
            <p className="recipe-steps-empty">Wszystkie dania z przepisów w tym tygodniu są już ugotowane, a ich składniki zeszły z zapasów.</p>
          ) : (
            <>
              <div className="week-list-toggles">
                <label>
                  <input type="checkbox" checked={usePantry} onChange={(event) => setUsePantry(event.target.checked)} />
                  <span>Uwzględnij zapasy</span>
                </label>
                <label>
                  <input type="checkbox" name="includeAlreadyAdded" checked={includeAdded}
                    onChange={(event) => setIncludeAdded(event.target.checked)} />
                  <span>Uwzględnij już dodane{addedCount > 0 && <span className="week-list-toggle-count"> ({addedCount})</span>}</span>
                </label>
              </div>
              {items.length === 0 ? (
                <p className="recipe-steps-empty">
                  {addedCount > 0 && !includeAdded
                    ? "Dania z tego tygodnia są już na liście zakupów. Zaznacz „Uwzględnij już dodane”, aby dodać je jeszcze raz."
                    : "Przepisy z tego tygodnia nie mają składników do dodania."}
                </p>
              ) : (
                <WeekShoppingRows week={week} rows={items} entryTitles={entryTitles} label="Składniki z tygodnia" />
              )}
            </>
          )}
          {fresh && outcome}
          {items.length > 0 && <p className="week-list-summary" aria-live="polite">Zaznaczone: {chosen.length}</p>}
          <button className="primary" disabled={pending || chosen.length === 0}>
            {pending ? "Dodawanie…" : chosen.length === 0 ? "Zaznacz składniki" : `Dodaj ${countLabel(chosen.length)} do listy`}
          </button>
        </form>
      </details>
      {/* After a submit without JavaScript the page comes back with the sheet closed; the answer waits here. */}
      {(state.notice || state.error) && fresh && <div className="week-list-outcome">{outcome}</div>}
    </>
  );
}
