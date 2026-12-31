"use client";

import { useMemo, useState } from "react";
import { cookAction, undoCookingAction, type CookingState } from "@/modules/cooking/actions";
import { planCooking, type CookingBatch, type CookingIngredient, type CookingRow, type RowChoice } from "@/modules/cooking/plan";
import type { Cooking } from "@/modules/cooking/service";
import type { PackageSize } from "@/modules/kitchen/amounts";
import { formatQuantity, scaleIngredients, unitAbbreviations } from "@/modules/kitchen/ingredients";
import { matchKey } from "@/modules/kitchen/match-key";
import { normalizeQuantityInput } from "@/modules/kitchen/validation";
import { packageUnits, type PackageUnit } from "@/modules/pantry/vocabulary";
import { packageField, PackageFields, type PackageFieldValue } from "../_pantry/package-fields";
import { quantityField } from "../_pantry/pantry-text";
import { ServingsStepper } from "../_recipes/recipe-servings";
import { ingredientCountLabel, servingsLabel } from "../_recipes/recipe-text";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";
import { FormMessage } from "../forms";
import { RoutedSheet } from "../sheet";
import { cookedDay, cookedTime, restText, takenText, takenLines } from "./cooking-text";

export type SheetBatch = CookingBatch & { revision: number };
export type CookView = {
  kind: "cook";
  /** Names this cooking: sent again after a lost answer, it takes nothing twice. */
  requestKey: string;
  source: { recipeId: string } | { entryId: string };
  title: string;
  /** Without a recipe there is nothing to take; the dish is only marked. */
  hasRecipe: boolean;
  servings: number;
  recipeServings: number;
  ingredients: CookingIngredient[];
  /** The pantry's batches of these products, in the order they are used. */
  batches: SheetBatch[];
  /** The package size each product had last, by `matchKey`. */
  lastSizes: Record<string, PackageSize>;
};
export type CookedView = { kind: "cooked"; cooking: Cooking };

/**
 * "Ugotowane": what will leave the pantry, before it does, and afterwards what left and "Cofnij". The address says what is
 * shown (`href.ts`), so both work as plain forms without JavaScript.
 */
export function CookingSheet({ view, today, place, closeHref, returnFocus }: {
  view: CookView | CookedView;
  today: string;
  /** "Poniedziałek, obiad" for a planned dish. */
  place?: string;
  closeHref: string;
  returnFocus?: string;
}) {
  const offline = () => ({ error: connectionError });
  const [cooked, cook, cooking] = useOnlineAction<CookingState>(cookAction, {}, offline);
  const [undone, undo, undoing] = useOnlineAction<CookingState>(undoCookingAction, {}, offline);
  const dish = view.kind === "cook" ? view.title : view.cooking.title;
  const title = view.kind === "cook" ? "Ugotowane" : view.cooking.undoneAt ? "Cofnięte" : `Ugotowane ${cookedDay(view.cooking.cookedAt, today)}`;
  return (
    <RoutedSheet title={title} subtitle={[dish, place].filter(Boolean).join(" · ")} closeHref={closeHref} returnFocus={returnFocus} opened={view}>
      {view.kind === "cook"
        ? <CookForm view={view} today={today} action={cook} pending={cooking} message={cooked.error ? cooked : undone} />
        : <CookedDish cooking={view.cooking} action={undo} pending={undoing} message={undone.error || undone.notice ? undone : cooked} />}
    </RoutedSheet>
  );
}

const isPackageUnit = (unit: string): unit is PackageUnit => (packageUnits as readonly string[]).includes(unit);
/** A typed amount: a number, `null` for nothing yet, `undefined` for something that is not an amount. */
function typed(text: string): number | null | undefined {
  const value = normalizeQuantityInput(text);
  if (value === null) return null;
  return typeof value === "number" && value > 0 && Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6 ? value : undefined;
}

type Edit = { include?: boolean; amounts: Record<string, string> };
const noEdit: Edit = { amounts: {} };
/** An amount typed in packages is not one in grams, so each unit keeps its own text. */
const slot = ({ unit }: Pick<CookingRow, "unit">) => unit ?? "";

function CookForm({ view, today, action, pending, message }: {
  view: CookView; today: string; action: (form: FormData) => void; pending: boolean; message: CookingState;
}) {
  const [servings, setServings] = useState(view.servings);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [sizeFields, setSizeFields] = useState<Record<string, PackageFieldValue>>({});

  const plan = useMemo(() => {
    const sizes = new Map(Object.entries(sizeFields).flatMap(([id, field]): [string, PackageSize][] => {
      const quantity = typed(field.quantity);
      return quantity && isPackageUnit(field.unit) ? [[id, { quantity, unit: field.unit }]] : [];
    }));
    const input = { ingredients: view.ingredients, recipeServings: view.recipeServings, servings, batches: view.batches, sizes };
    // First without the typed amounts: only then is it known which unit each row asks for.
    const units = new Map(planCooking(input).rows.map((row) => [row.id, row.unit]));
    const choices = new Map(Object.entries(edits).map(([id, { include, amounts }]): [string, RowChoice] => {
      const unit = units.get(id) ?? null;
      const quantity = typed(amounts[unit ?? ""] ?? "");
      return [id, { include, amount: quantity ? { quantity, unit } : null }];
    }));
    return planCooking({ ...input, choices });
  }, [view, servings, edits, sizeFields]);

  const scaled = scaleIngredients(view.ingredients, view.recipeServings, servings);
  const text = (row: CookingRow) => edits[row.id]?.amounts[slot(row)] ?? (row.amount === null ? "" : quantityField(row.amount));
  const invalid = plan.rows.filter((row) => row.include && (typed(text(row)) === undefined || (row.kind === "measured" && typed(text(row)) === null)));
  const unclear = plan.rows.filter((row) => row.unclear);
  const going = plan.rows.filter(({ uses }) => uses.length > 0).length;
  const edit = (id: string, change: (edit: Edit) => Edit) => setEdits((all) => ({ ...all, [id]: change(all[id] ?? noEdit) }));

  return (
    <form action={action} className="field-stack cook-form" aria-label="Ugotowane">
      <input type="hidden" name="requestKey" value={view.requestKey} />
      {"entryId" in view.source ? <input type="hidden" name="entryId" value={view.source.entryId} />
        : <input type="hidden" name="recipeId" value={view.source.recipeId} />}
      <input type="hidden" name="servings" value={servings} />
      {view.batches.map(({ id, revision }) => <input key={id} type="hidden" name="seen" value={`${id}:${revision}`} />)}
      {view.hasRecipe && (
        <div className="list-sheet-servings">
          <span>Porcje</span>
          <ServingsStepper value={servings} onChange={setServings} label="Ugotowane porcje" outputLabel="Porcje" />
        </div>
      )}
      {!view.hasRecipe ? <p className="plan-sheet-note">To danie nie ma przepisu, więc zapasy się nie zmienią.</p>
        : plan.rows.length === 0 ? <p className="plan-sheet-note">Ten przepis nie ma składników, więc zapasy się nie zmienią.</p> : (
          <>
            <p className="plan-sheet-note" id="cook-rows-note">Zaznaczone składniki zejdą z zapasów. Popraw ilość, jeśli poszło inaczej.</p>
            <ul className="list-sheet-rows" aria-label="Składniki" aria-describedby="cook-rows-note">
              {plan.rows.map((row, index) => (
                <CookRow key={row.id} row={row} needed={row.kind === "measured" ? "" : formatQuantity(scaled[index].quantity, scaled[index].unit)}
                  today={today} text={text(row)} invalid={invalid.includes(row)} lastSizes={view.lastSizes} sizes={sizeFields}
                  onInclude={(include) => edit(row.id, (now) => ({ ...now, include }))}
                  onAmount={(value) => edit(row.id, (now) => ({ include: true, amounts: { ...now.amounts, [slot(row)]: value } }))}
                  onSize={(batchId, value) => {
                    setSizeFields((all) => ({ ...all, [batchId]: value }));
                    // Saying what a package holds is asking for it to be counted.
                    if (typed(value.quantity) && isPackageUnit(value.unit)) edit(row.id, (now) => ({ ...now, include: true }));
                  }} />
              ))}
            </ul>
          </>
        )}
      <FormMessage state={message} />
      {invalid.length > 0 && <p className="form-error">Popraw ilość: {invalid.map(({ name }) => name).join(", ")}.</p>}
      {unclear.length > 0 && <p className="form-error">Wpisz, ile zeszło, albo odznacz: {unclear.map(({ name }) => name).join(", ")}.</p>}
      <button className="primary" disabled={pending || invalid.length > 0 || unclear.length > 0}>
        {pending ? "Zapisywanie…" : going === 0 ? "Oznacz jako ugotowane" : `Ugotowane, odejmij ${ingredientCountLabel(going)}`}
      </button>
      {going === 0 && plan.rows.length > 0 && <p className="plan-sheet-note">Nic nie zejdzie z zapasów.</p>}
    </form>
  );
}

function CookRow({ row, needed, today, text, invalid, sizes, lastSizes, onInclude, onAmount, onSize }: {
  row: CookingRow;
  /** The recipe's amount, where the field asks for another unit. */
  needed: string;
  today: string;
  text: string;
  invalid: boolean;
  sizes: Readonly<Record<string, PackageFieldValue>>;
  lastSizes: Readonly<Record<string, PackageSize>>;
  onInclude: (include: boolean) => void;
  onAmount: (text: string) => void;
  onSize: (batchId: string, value: PackageFieldValue) => void;
}) {
  const rest = restText(row);
  const takeable = row.kind !== "info";
  const unit = row.unit === null ? "szt." : unitAbbreviations[row.unit];
  return (
    <li className="list-sheet-row cook-row" data-skipped={!row.include || undefined}>
      <input type="hidden" name="row" value={row.id} />
      {takeable ? (
        <label className="list-sheet-include">
          <input type="checkbox" name={`take_${row.id}`} checked={row.include} onChange={(event) => onInclude(event.target.checked)} />
          <span className="sr-only">Odejmij z zapasów: {row.name}</span>
        </label>
      ) : <span />}
      <div className="list-sheet-fields">
        <div className="cook-row-line">
          <span className="cook-row-name">
            <span>{row.name}</span>
            {needed && <span className="cook-row-needed">{needed}</span>}
            {row.usuallyAtHome && <span className="recipe-at-home">zwykle w domu</span>}
          </span>
          {takeable && (
            <span className="cook-row-amount">
              <input name={`amount_${row.id}`} inputMode="decimal" maxLength={12} autoComplete="off" value={text} aria-label={`Ile zeszło (${unit}): ${row.name}`}
                aria-invalid={invalid || row.unclear || undefined} onChange={(event) => onAmount(event.target.value)} />
              <span aria-hidden="true">{unit}</span>
              <input type="hidden" name={`unit_${row.id}`} value={row.unit ?? ""} />
            </span>
          )}
        </div>
        {(row.uses.length > 0 || rest) && (
          <span className="cook-row-plan">
            {takenLines(row, today).map((line, index) => <span key={index}>{line}</span>)}
            {row.uses.length > 0 && row.missing > 0 && <strong>brakło {row.approximate ? "ok. " : ""}{formatQuantity(row.missing, row.unit)}</strong>}
            {rest && <span>{rest}</span>}
          </span>
        )}
        {row.askSizes.map((batch) => (
          <PackageFields key={batch.id} names={{ quantity: `pq_${batch.id}`, unit: `pu_${batch.id}` }} value={sizes[batch.id] ?? packageField(null)}
            onChange={(value) => onSize(batch.id, value)} product={batch.name} suggestion={lastSizes[matchKey(batch.name)]} />
        ))}
      </div>
    </li>
  );
}

function CookedDish({ cooking, action, pending, message }: {
  cooking: Cooking; action: (form: FormData) => void; pending: boolean; message: CookingState;
}) {
  const { id, servings, cookedAt, cookedBy, undoneAt, taken } = cooking;
  return (
    <div className="cooked-dish">
      <p className="cooked-dish-meta">{[servingsLabel(servings), cookedTime(cookedAt), cookedBy].filter(Boolean).join(" · ")}</p>
      {taken.length === 0 ? <p>Nic nie zeszło z zapasów.</p> : (
        <section aria-labelledby="cooked-taken">
          <h3 id="cooked-taken">{undoneAt ? "Wróciło do zapasów" : "Zeszło z zapasów"}</h3>
          <ul className="cooked-taken">
            {taken.map((item, index) => <li key={index}><span>{item.name}</span><span>{takenText(item)}</span></li>)}
          </ul>
        </section>
      )}
      <FormMessage state={undoneAt && !message.error && !message.notice ? { notice: "To ugotowanie zostało cofnięte." } : message} />
      {!undoneAt && (
        <form action={action} className="cooked-undo">
          <input type="hidden" name="id" value={id} />
          <button className="secondary" disabled={pending}>{pending ? "Cofanie…" : "Cofnij ugotowanie"}</button>
          {taken.length > 0 && <p className="plan-sheet-note">Te ilości wrócą do zapasów. Późniejsze zmiany w zapasach zostaną.</p>}
        </form>
      )}
    </div>
  );
}
