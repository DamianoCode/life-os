"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FormMessage } from "@/app/forms";
import { compareNeeds, coverageOf, stockByProduct, type StockBatch } from "@/modules/kitchen/amounts";
import { formatQuantity, scaleIngredients } from "@/modules/kitchen/ingredients";
import { addRecipeToListAction, type FormState } from "@/modules/kitchen/shopping-actions";
import { purchaseAmount } from "@/modules/kitchen/units";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { ServingsStepper, useShownServings } from "./recipe-servings";
import { plural } from "./recipe-text";
import { needOf, stockLine } from "./stock-line";

export type ListIngredient = {
  id: string;
  name: string;
  /** The name this household shops for instead ("dynia" for the recipe's "dyni"), remembered from earlier lists. */
  shoppingName: string | null;
  quantity: number | null;
  unit: IngredientUnit | null;
  note: string | null;
  usuallyAtHome: boolean;
};

/** `include`: what the person chose; until then the row follows what is at home for the servings shown. */
type Row = { include?: boolean; name: string; remember: boolean; rememberTouched: boolean };

function initialRows(ingredients: readonly ListIngredient[]): Record<string, Row> {
  return Object.fromEntries(ingredients.map((item) => [item.id, {
    name: item.shoppingName ?? item.name,
    remember: false,
    rememberTouched: false,
  }]));
}

type Choice = { ingredients: readonly ListIngredient[]; rows: Record<string, Row> };

/** The rows after the recipe was read again. An edit gives its ingredients new ids; what was chosen stays with the same name. */
function carryRows({ ingredients: before, rows }: Choice, ingredients: readonly ListIngredient[]) {
  const byName = new Map(before.map(({ id, name }) => [name, rows[id]]));
  const fresh = initialRows(ingredients);
  return Object.fromEntries(ingredients.map(({ id, name }) => [id, rows[id] ?? byName.get(name) ?? fresh[id]]));
}

const subscribeNothing = () => () => {};
/** False in the server HTML and before hydration: the fields cannot change what is sent until JavaScript runs. */
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

const countLabel = (count: number) => `${count} ${plural(count, "pozycję", "pozycje", "pozycji")}`;

/**
 * "Dodaj do listy zakupów": the recipe's ingredients for the chosen servings, each with a checkbox
 * and the name it gets on the list. Editing a name shows and ticks
 * "zapamiętaj nazwę", so the next time this recipe goes to the list it is already right.
 * The same drawer / bottom sheet as "Dodaj zadanie"; without JavaScript it adds the default selection (the fields
 * stay disabled until JavaScript runs, so what is shown is what is sent).
 *
 * With `closeHref` the sheet belongs to the address instead (e.g. `?braki=<recipe>` in "Z tego, co mam"): it renders
 * open, its button is hidden, and "Zamknij", the backdrop and Escape go to `closeHref`, so it closes without
 * JavaScript too and the result of a plain form post stays on screen.
 */
export function AddToListSheet({
  recipeId, householdId, servings, ingredients, stock, label = "Dodaj do listy zakupów", closeHref,
}: {
  recipeId: string;
  householdId: string;
  /** The recipe's own serving count, which the quantities are written for. */
  servings: number;
  ingredients: readonly ListIngredient[];
  /**
   * The pantry's batches of these products (`stockOf`). What there is enough of starts unticked, like what is usually at
   * home, and a product there is too little of goes to the list as the missing amount.
   */
  stock?: readonly StockBatch[];
  /** The button's text. */
  label?: string;
  /** Render open, closed by going to this address (see above). */
  closeHref?: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(addRecipeToListAction, {});
  const [shownServings] = useShownServings(servings);
  const [listServings, setListServings] = useState(shownServings);
  const [choice, setChoice] = useState(() => ({ ingredients, rows: initialRows(ingredients) }));
  // The page may bring an edited recipe while the sheet stays, so the rows always follow the ingredients shown.
  const rows = choice.ingredients === ingredients ? choice.rows : carryRows(choice, ingredients);
  const setRows = (next: Record<string, Row>) => setChoice({ ingredients, rows: next });
  // A message belongs to the visit that produced it; reopening the sheet starts clean.
  const [seenState, setSeenState] = useState<FormState | null>(null);
  const sheetRef = useRef<HTMLDetailsElement>(null);

  const products = useMemo(() => stockByProduct(stock ?? []), [stock]);
  const scaled = scaleIngredients(ingredients, servings, listServings);
  const needs = scaled.map(needOf);
  const comparisons = compareNeeds(needs, products);
  const shown = scaled.map((item, index) => {
    const comparison = comparisons[index];
    const atHome = coverageOf(comparison);
    // Enough at home and ticked all the same: the person wants the recipe's amount.
    const lacking = comparison.kind !== "incomparable" && comparison.missing > 0 ? comparison.missing : item.quantity;
    const toBuy = lacking === null ? null : purchaseAmount(lacking, item.unit);
    return {
      ...item, toBuy, include: rows[item.id].include ?? (!item.usuallyAtHome && atHome !== "enough"),
      home: stock && atHome !== "none" ? stockLine(needs[index], comparison, products).text : null,
      atHome,
    };
  });
  const chosen = shown.filter(({ include }) => include);
  const items = chosen.map(({ id, toBuy, unit }) => ({
    ingredientId: id, name: rows[id].name.trim(), quantity: toBuy, unit, rememberName: rows[id].remember,
  }));
  const allAtHome = shown.length > 0 && chosen.length === 0 && shown.every(({ atHome, usuallyAtHome }) => usuallyAtHome || atHome === "enough");
  const missingName = items.some(({ name }) => !name);
  const fresh = state !== seenState;

  function update(id: string, change: Partial<Row>) {
    setRows({ ...rows, [id]: { ...rows[id], ...change } });
  }

  function close() {
    if (closeHref) {
      router.replace(closeHref, { scroll: false });
      return;
    }
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  return (
    <details ref={sheetRef} className={`expense-entry expense-sheet list-sheet${closeHref ? " list-sheet-routed" : ""}`}
      open={closeHref ? true : undefined} onKeyDown={(event) => {
      if (event.key === "Escape" && sheetRef.current?.open) {
        event.preventDefault();
        close();
      }
    }}>
      <summary className="secondary list-sheet-button" onClick={() => {
        // Each opening starts from the servings on screen and the names remembered so far. On click, not on the
        // (later, asynchronous) toggle event, so nothing typed right after opening is thrown away.
        if (sheetRef.current?.open) return;
        setListServings(shownServings);
        setRows(initialRows(ingredients));
        setSeenState(state);
      }}>
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 9h15l-1.3 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3zM8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M12 12.5v4M10 14.5h4" />
        </svg>
        {label}
      </summary>
      {closeHref
        ? <Link className="sheet-backdrop" href={closeHref} replace scroll={false} aria-hidden="true" tabIndex={-1} />
        : <div className="sheet-backdrop" aria-hidden="true" onClick={close} />}
      <form className="form-panel field-stack list-sheet-form" action={action} aria-label="Dodaj do listy zakupów">
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Na listę zakupów</h2>
          {closeHref
            ? <Link className="quiet sheet-close" href={closeHref} replace scroll={false}>Zamknij</Link>
            : <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>}
        </div>
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="recipeId" value={recipeId} />
        <input type="hidden" name="servings" value={listServings} />
        <input type="hidden" name="items" value={JSON.stringify(items)} />
        <div className="list-sheet-servings">
          <span>Ilości na</span>
          <ServingsStepper value={listServings} onChange={setListServings} label="Porcje na liście zakupów" outputLabel="Porcje na liście" />
        </div>
        {ingredients.length === 0 ? (
          <p className="recipe-steps-empty">Ten przepis nie ma składników do dodania.</p>
        ) : (
          <ul className="list-sheet-rows" aria-label="Składniki do kupienia">
            {shown.map((item) => {
              const row = rows[item.id];
              const { include } = item;
              const amount = formatQuantity(include ? item.toBuy : item.quantity, item.unit);
              return (
                <li key={item.id} className="list-sheet-row" data-skipped={!include || undefined}>
                  <label className="list-sheet-include">
                    <input type="checkbox" checked={include} disabled={!hydrated} onChange={(event) => update(item.id, { include: event.target.checked })} />
                    <span className="sr-only">Kup: {item.name}</span>
                  </label>
                  <div className="list-sheet-fields">
                    <span className="list-sheet-name">
                      <input value={row.name} maxLength={120} aria-label={`Nazwa na liście: ${item.name}`} disabled={!hydrated || !include}
                        aria-invalid={include && !row.name.trim() ? true : undefined}
                        onChange={(event) => update(item.id, {
                          name: event.target.value,
                          ...(row.rememberTouched ? {} : { remember: event.target.value.trim() !== (item.shoppingName ?? item.name) }),
                        })} />
                      {amount && <span className="list-sheet-amount">{amount}</span>}
                    </span>
                    <span className="list-sheet-meta">
                      {item.usuallyAtHome && <span className="recipe-at-home">zwykle w domu</span>}
                      {item.home && <span className="list-sheet-home">{item.home}</span>}
                      {/* Only a name that differs from the recipe's is worth remembering (or forgetting). */}
                      {include && (row.name.trim() !== item.name || item.shoppingName !== null) && (
                        <label className="list-sheet-remember">
                          <input type="checkbox" checked={row.remember}
                            onChange={(event) => update(item.id, { remember: event.target.checked, rememberTouched: true })} />
                          <span>zapamiętaj nazwę</span><span className="sr-only"> ({item.name})</span>
                        </label>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {fresh && state.notice ? (
          <p role="status" className="form-notice list-sheet-notice">
            {state.notice}{" "}
            <Link href={`/zakupy?dom=${encodeURIComponent(householdId)}`}>Przejdź do listy</Link>
          </p>
        ) : fresh ? <FormMessage state={state} /> : null}
        {allAtHome && <p className="recipe-steps-empty">Wszystko jest w domu. Zaznacz, co mimo to chcesz kupić.</p>}
        {missingName && <p className="form-error">Wpisz nazwę każdego zaznaczonego składnika.</p>}
        <button className="primary" disabled={pending || items.length === 0 || missingName}>
          {pending ? "Dodawanie…" : items.length === 0 ? "Zaznacz składniki" : `Dodaj ${countLabel(items.length)} do listy`}
        </button>
      </form>
    </details>
  );
}
