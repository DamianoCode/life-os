"use client";

import { formatQuantity, scaleIngredients } from "@/modules/kitchen/ingredients";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { ServingsStepper, useShownServings } from "./recipe-servings";
import { plural } from "./recipe-text";

export type ShownIngredient = {
  key: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  note: string | null;
  usuallyAtHome: boolean;
};

/**
 * The ingredient list with a servings stepper. Changing servings rescales amounts on the spot;
 * nothing is saved, so the recipe keeps its own serving count. Inside `RecipeServingsProvider` the count is shared.
 */
export function RecipeIngredients({ servings, ingredients, fixedServings }: {
  servings: number;
  ingredients: ShownIngredient[];
  /** Amounts for exactly this many, without the stepper: a planned dish has its own servings. */
  fixedServings?: number;
}) {
  const [chosenServings, setShownServings] = useShownServings(servings);
  const shownServings = fixedServings ?? chosenServings;
  const scaled = scaleIngredients(ingredients, servings, shownServings);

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
