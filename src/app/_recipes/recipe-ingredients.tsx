"use client";

import { useState } from "react";
import { formatQuantity, scaleIngredients } from "@/modules/kitchen/ingredients";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { plural } from "./recipe-text";

export type ShownIngredient = {
  key: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  note: string | null;
  usuallyAtHome: boolean;
};

const maxServings = 50;

/**
 * The ingredient list with a servings stepper. Changing servings rescales amounts on the spot;
 * nothing is saved, so the recipe keeps its own serving count.
 */
export function RecipeIngredients({ servings, ingredients }: { servings: number; ingredients: ShownIngredient[] }) {
  const [shownServings, setShownServings] = useState(servings);
  const scaled = scaleIngredients(ingredients, servings, shownServings);

  return (
    <>
      <div className="recipe-ingredients-head">
        <h2 id="recipe-ingredients-heading">Składniki</h2>
        <div className="servings-stepper" role="group" aria-label="Liczba porcji">
          <button type="button" className="quiet" aria-label="Mniej porcji" disabled={shownServings <= 1}
            onClick={() => setShownServings((value) => Math.max(1, value - 1))}>
            <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 12h12" /></svg>
          </button>
          <output aria-live="polite" aria-label="Porcje">
            <strong>{shownServings}</strong> {plural(shownServings, "porcja", "porcje", "porcji")}
          </output>
          <button type="button" className="quiet" aria-label="Więcej porcji" disabled={shownServings >= maxServings}
            onClick={() => setShownServings((value) => Math.min(maxServings, value + 1))}>
            <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 6v12M6 12h12" /></svg>
          </button>
        </div>
      </div>
      {shownServings !== servings && (
        <p className="recipe-scaled-note">
          Przepis podaje ilości na {servings} {plural(servings, "porcję", "porcje", "porcji")}.{" "}
          <button type="button" className="recipe-scaled-reset" onClick={() => setShownServings(servings)}>Przywróć</button>
        </p>
      )}
      {ingredients.length === 0 ? (
        <p className="recipe-steps-empty">Ten przepis nie ma jeszcze składników.</p>
      ) : (
        <ul className="recipe-ingredient-list">
          {scaled.map((item) => {
            const amount = formatQuantity(item.quantity, item.unit);
            return (
              <li key={item.key} data-at-home={item.usuallyAtHome || undefined}>
                <span className="recipe-ingredient-amount">{amount}</span>
                <span className="recipe-ingredient-name">
                  {item.name}
                  {item.usuallyAtHome && <span className="recipe-at-home">zwykle w domu</span>}
                  {item.note && <span className="recipe-ingredient-note">{item.note}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
