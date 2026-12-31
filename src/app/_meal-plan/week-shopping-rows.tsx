"use client";

import { useState } from "react";
import { formatQuantity, unitAbbreviations } from "@/modules/kitchen/ingredients";
import { ingredientUnits, unitLabels, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import { planWeekShopping, type WeekShoppingItem } from "@/modules/meal-plan/shopping-plan";
import type { WeekShoppingSource } from "@/modules/meal-plan/shopping-source";
import { ChevronIcon } from "../_tasks/task-icons";
import { quantityField, stockText } from "../_pantry/pantry-text";
import { plural } from "../_recipes/recipe-text";

/** What the user changed in a row; anything left out follows the computed proposal. An amount and its unit go together: a refresh may turn g into kg. */
type RowEdit = { name?: string; include?: boolean; quantity?: string; unit?: string };

export const countLabel = (count: number) => `${count} ${plural(count, "pozycję", "pozycje", "pozycji")}`;

/** The prefilled amount. Never 0, so ticking a covered row buys the meals' amount instead of being refused. */
const proposedQuantity = ({ proposed }: WeekShoppingItem) => proposed === null ? "" : quantityField(proposed);

/**
 * "potrzeba 750 g · w zapasach 500 g", "… ok. 640 g", "… 2 opak., nie wiadomo, czy wystarczy": only when the pantry has
 * something to say about this product.
 */
function pantryHint({ needed, inPantry, toBuy, approximate, uncompared, stock, unit }: WeekShoppingItem): string | null {
  const unknown = stockText(uncompared);
  if (needed === null) return unknown ? `w zapasach ${unknown}` : null;
  if (inPantry === null && !unknown) return null;
  const amount = inPantry === null || (inPantry === 0 && unknown) ? null : `${approximate ? "ok. " : ""}${formatQuantity(inPantry, unit)}`;
  // Enough for two spoons: "1 l" says more than "66⅔ łyż.".
  const inSpoons = unit === "lyzka" || unit === "lyzeczka" || unit === "szklanka";
  const known = inSpoons && toBuy === 0 ? `${stockText(stock)}${approximate ? `, ${amount}` : ""}` : amount;
  return `potrzeba ${formatQuantity(needed, unit)} · w zapasach ${[known, unknown && `${unknown}, nie wiadomo, czy wystarczy`].filter(Boolean).join(" i ")}`;
}

/**
 * The week's shopping proposal (`planWeekShopping`, the same as the server's) with what the person changed in it. Shared by
 * the sheet in Jadłospis and the shopping step of "Przegląd tygodnia".
 */
export function useWeekShopping(source: WeekShoppingSource) {
  const [usePantry, setUsePantry] = useState(true);
  const [includeAdded, setIncludeAdded] = useState(false);
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const items = planWeekShopping(source.entries, {
    pantry: usePantry ? source.pantry : undefined, includeAlreadyAdded: includeAdded, list: source.list, names: source.pantry.map(({ name }) => name),
  });
  const row = (item: WeekShoppingItem) => {
    const edit = edits[item.key] ?? {};
    return { name: edit.name ?? item.name, include: edit.include ?? item.selected, quantity: edit.quantity ?? proposedQuantity(item), unit: edit.unit ?? item.unit ?? "" };
  };
  return {
    items, row, usePantry, setUsePantry, includeAdded, setIncludeAdded,
    chosen: items.filter((item) => row(item).include),
    entryIds: [...new Set(items.flatMap(({ entryIds }) => entryIds))],
    addedCount: source.entries.filter(({ addedToListAt, cooked }) => addedToListAt !== null && !cooked).length,
    /** Every dish from a recipe is already cooked, so nothing is left to shop for. */
    allCooked: source.entries.length > 0 && source.entries.every(({ cooked }) => cooked),
    update: (item: WeekShoppingItem, change: RowEdit) => setEdits((current) => ({ ...current, [item.key]: { ...current[item.key], ...change } })),
    reset: () => {
      setUsePantry(true);
      setIncludeAdded(false);
      setEdits({});
    },
  };
}
const amountText = (quantity: string, unit: string) =>
  quantity.trim() === "" ? "dowolnie" : [quantity, unitAbbreviations[unit as IngredientUnit] ?? ""].filter(Boolean).join(" ");

export type WeekShopping = ReturnType<typeof useWeekShopping>;

/** Rows with a checkbox, the quantity to buy and its unit, named as `parseAddWeekToShoppingForm` reads them. `rows`: some of `week.items`. */
export function WeekShoppingRows({ week, rows, entryTitles, label, compact = false }: {
  week: WeekShopping; rows: readonly WeekShoppingItem[]; entryTitles: Readonly<Record<string, string>>; label: string;
  /** The amount as text; its fields unfold on a tap. */
  compact?: boolean;
}) {
  return (
    <ul className="list-sheet-rows" aria-label={label}>
      {rows.map((item) => {
        const index = week.items.indexOf(item);
        const current = week.row(item);
        const off = !current.include;
        const hint = pantryHint(item);
        const from = [...new Set(item.entryIds.map((id) => entryTitles[id]).filter(Boolean))];
        const rename = (
          <input className="week-list-rename" name={`name_${index}`} maxLength={120} autoComplete="off" aria-label={`Nazwa na liście: ${item.name}`} value={current.name}
            onChange={(event) => week.update(item, { name: event.target.value })}
            onBlur={() => { if (current.name.trim() === "") week.update(item, { name: undefined }); }} />
        );
        const amount = (
          <div className="week-list-amount">
            <input name={`q_${index}`} inputMode="decimal" maxLength={12} autoComplete="off" disabled={off}
              aria-label={`Ilość: ${item.name}`} placeholder="ilość" value={current.quantity}
              onChange={(event) => week.update(item, { quantity: event.target.value, unit: current.unit })} />
            <select name={`unit_${index}`} aria-label={`Jednostka: ${item.name}`} disabled={off} value={current.unit}
              onChange={(event) => week.update(item, { unit: event.target.value, quantity: current.quantity })}>
              <option value="">bez jednostki</option>
              {ingredientUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
            </select>
          </div>
        );
        return (
          <li key={item.key} className="list-sheet-row week-list-row" data-skipped={off || undefined}>
            <label className="list-sheet-include">
              <input type="checkbox" name={`sel_${index}`} checked={current.include}
                onChange={(event) => week.update(item, { include: event.target.checked })} />
              <span className="sr-only">Kup: {item.name}</span>
            </label>
            <div className="list-sheet-fields">
              <span className="week-list-name">
                {compact ? <span>{current.name}</span> : (
                  <details className="week-list-name-change">
                    <summary><span className="sr-only">Zmień nazwę: </span><span>{current.name}</span><ChevronIcon /></summary>
                    {rename}
                  </details>
                )}
                {item.usuallyAtHome && <span className="recipe-at-home">zwykle w domu</span>}
              </span>
              {compact ? (
                <details className="week-list-change">
                  <summary><span className="sr-only">Zmień ilość: {item.name}, teraz </span>{amountText(current.quantity, current.unit)}<ChevronIcon /></summary>
                  {rename}
                  {amount}
                </details>
              ) : amount}
              {hint && <span className="week-list-hint">{hint}</span>}
              {from.length > 0 && <span className="week-list-hint week-list-from">z: {from.join(", ")}</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
