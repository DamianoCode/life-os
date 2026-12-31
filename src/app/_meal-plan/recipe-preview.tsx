"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { recipePhotoHref } from "@/modules/kitchen/photo/href";
import type { RecipePreview } from "@/modules/kitchen/preview";
import { CookLink } from "../_cooking/cook-link";
import { RecipeIngredients } from "../_recipes/recipe-ingredients";
import { RecipeSteps } from "../_recipes/recipe-steps";
import { prepTimeLabel } from "../_recipes/recipe-text";
import { entryTitle, type PlanEntry } from "./plan-state";

type Loaded = { status: "loading" | "gone" | "signed-out" | "failed" } | { status: "ready"; recipe: RecipePreview };

/** A phone that lost its connection may never get an answer; then "Spróbuj ponownie" beats waiting. */
const patienceMs = 15_000;

async function load(recipeId: string, signal: AbortSignal): Promise<Loaded> {
  const response = await fetch(`/przepisy/${recipeId}/podglad`, { signal, headers: { accept: "application/json" } });
  if (response.status === 404) return { status: "gone" };
  if (response.status === 401) return { status: "signed-out" };
  if (!response.ok) return { status: "failed" };
  return { status: "ready", recipe: await response.json() as RecipePreview };
}

/** Reads the recipe once the drawer asks for it (`null`: not needed), again after `retry`. */
export function useRecipePreview(recipeId: string | null) {
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!recipeId) return;
    const request = new AbortController();
    let left = false;
    const timer = setTimeout(() => request.abort(), patienceMs);
    setLoaded({ status: "loading" });
    load(recipeId, request.signal).catch((): Loaded => ({ status: "failed" })).then((result) => {
      clearTimeout(timer);
      if (!left) setLoaded(result);
    });
    return () => {
      left = true;
      clearTimeout(timer);
      request.abort();
    };
  }, [recipeId, attempt]);

  return { loaded, retry: () => setAttempt((count) => count + 1) };
}

/** A planned dish's recipe beside the week: the photo, what can be done with the dish, amounts for the planned servings, steps. */
export function RecipePreviewBody({ entry, cookHref, loaded, error, onRetry, onServings, onMove }: {
  entry: PlanEntry;
  cookHref: string;
  loaded: Loaded;
  /** A change made from here that the server refused; the week's own message is behind the drawer. */
  error: string;
  onRetry: () => void;
  onServings: () => void;
  onMove: () => void;
}) {
  return (
    <div className="plan-preview">
      {error && <p role="alert" className="form-error">{error}</p>}
      {entry.photoId && (
        <img className="plan-preview-photo" src={recipePhotoHref(entry.photoId, "duze")} alt={`Zdjęcie dania: ${entryTitle(entry)}`} decoding="async" />
      )}
      <div className="plan-preview-actions">
        <CookLink className={entry.cooked ? "secondary" : "primary"} href={cookHref} cooked={entry.cooked} />
        <Link className="secondary" href={`/przepisy/${entry.recipeId}`}>
          Otwórz przepis
        </Link>
        <button type="button" className="secondary" onClick={onServings}>Zmień porcje</button>
        <button type="button" className="secondary" onClick={onMove}>Przenieś</button>
      </div>
      {entry.note && <p className="plan-preview-note"><strong>Notatka:</strong> {entry.note}</p>}
      <p role="status" className="plan-preview-status">{loaded.status === "loading" ? "Wczytuję przepis…" : ""}</p>
      {loaded.status === "loading" ? (
        <div className="plan-preview-skeleton" aria-hidden="true"><span /><span /><span /><span /><span /></div>
      ) : loaded.status === "ready" ? (
        <>
          <section className="plan-preview-section" aria-labelledby="recipe-ingredients-heading">
            <RecipeIngredients servings={loaded.recipe.servings} fixedServings={entry.servings} pantry={loaded.recipe.pantry}
              ingredients={loaded.recipe.ingredients.map(({ id, ...ingredient }) => ({ key: id, ...ingredient }))} />
          </section>
          <section className="plan-preview-section" aria-labelledby="plan-preview-steps">
            <div className="recipe-ingredients-head">
              <h2 id="plan-preview-steps">Przygotowanie</h2>
              {loaded.recipe.prepMinutes !== null && <span className="recipe-ingredients-for">{prepTimeLabel(loaded.recipe.prepMinutes)}</span>}
            </div>
            <RecipeSteps instructions={loaded.recipe.instructions} />
          </section>
        </>
      ) : (
        <div className="plan-preview-problem" role="alert">
          {loaded.status === "gone" ? <p>Tego przepisu już nie ma w książce przepisów. Danie zostaje w jadłospisie.</p>
            : loaded.status === "signed-out" ? <p>Sesja wygasła. <a href="/logowanie">Zaloguj się ponownie</a>, żeby zobaczyć przepis.</p> : (
              <>
                <p>Nie udało się wczytać przepisu. Sprawdź połączenie i spróbuj ponownie.</p>
                <button type="button" className="secondary" onClick={onRetry}>Spróbuj ponownie</button>
              </>
            )}
        </div>
      )}
    </div>
  );
}
