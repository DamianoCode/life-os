"use client";

import Link from "next/link";
import { useMemo } from "react";
import { compareNeeds, stockByProduct, type StockBatch } from "@/modules/kitchen/amounts";
import { formatQuantity, scaleIngredients } from "@/modules/kitchen/ingredients";
import { itemKey } from "@/modules/kitchen/merge";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { productDomId } from "../_pantry/pantry-text";
import { ServingsStepper, useShownServings } from "./recipe-servings";
import { plural } from "./recipe-text";
import { needOf, stockLine } from "./stock-line";

export type ShownIngredient = {
  key: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  /** Left out where nothing is compared with the pantry. */
  shoppingName?: string | null;
  note: string | null;
  usuallyAtHome: boolean;
};

/**
 * The ingredient list with a servings stepper. Changing servings rescales amounts on the spot;
 * nothing is saved, so the recipe keeps its own serving count. Inside `RecipeServingsProvider` the count is shared.
 * With `pantry` every line quietly says what is at home for the amount shown.
 */
export function RecipeIngredients({ servings, ingredients, pantry, fixedServings }: {
  servings: number;
  ingredients: ShownIngredient[];
  /** The pantry's batches of these products (`stockOf`) and its address; left out when the pantry is not in use. */
  pantry?: { stock: readonly StockBatch[]; href: string };
  /** Amounts for exactly this many, without the stepper: a planned dish has its own servings. */
  fixedServings?: number;
}) {
  const [chosenServings, setShownServings] = useShownServings(servings);
  const shownServings = fixedServings ?? chosenServings;
  const scaled = scaleIngredients(ingredients, servings, shownServings);
  const products = useMemo(() => stockByProduct(pantry?.stock ?? []), [pantry?.stock]);
  const needs = scaled.map(needOf);
  const lines = pantry && compareNeeds(needs, products).map((comparison, index) => ({ comparison, ...stockLine(needs[index], comparison, products) }));

  return (
    <>
      <div className="recipe-ingredients-head">
        <h2 id="recipe-ingredients-heading">Składniki</h2>
        {fixedServings === undefined ? <ServingsStepper value={shownServings} onChange={setShownServings} />
          : <span className="recipe-ingredients-for">na {fixedServings} {plural(fixedServings, "porcję", "porcje", "porcji")}</span>}
      </div>
      {fixedServings === undefined && shownServings !== servings && (
        <p className="recipe-scaled-note">
          Przepis podaje ilości na {servings} {plural(servings, "porcję", "porcje", "porcji")}.{" "}
          <button type="button" className="recipe-scaled-reset" onClick={() => setShownServings(servings)}>Przywróć</button>
        </p>
      )}
      {ingredients.length === 0 ? (
        <p className="recipe-steps-empty">Ten przepis nie ma jeszcze składników.</p>
      ) : (
        <ul className="recipe-ingredient-list">
          {scaled.map((item, index) => {
            const home = lines?.[index];
            // What is usually at home is often not written down in the pantry, and that is fine.
            const shown = home && !(home.coverage === "none" && item.usuallyAtHome) ? home : undefined;
            const amount = formatQuantity(item.quantity, item.unit);
            return (
              <li key={item.key} data-at-home={item.usuallyAtHome || undefined}>
                <span className="recipe-ingredient-amount">{amount}</span>
                <span className="recipe-ingredient-name">
                  {item.name}
                  {item.usuallyAtHome && <span className="recipe-at-home">zwykle w domu</span>}
                  {item.note && <span className="recipe-ingredient-note">{item.note}</span>}
                  {shown && (
                    <span className="recipe-ingredient-stock" data-coverage={shown.coverage}>
                      {shown.text}
                      {shown.askSize && (
                        <Link href={`${pantry?.href}#${productDomId(itemKey(shown.comparison.uncompared[0].name, shown.comparison.uncompared[0].unit))}`}>
                          Podaj wielkość opakowania<span className="sr-only"> ({item.name})</span>
                        </Link>
                      )}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
