"use client";

import { useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  cookbookPreviewRows, cookbookSaveBody, defaultCookbookSelection, filterCookbookRows,
} from "@/modules/kitchen/cookbook/import-preview";
import type { CookbookImportedRecipe } from "@/modules/kitchen/cookbook/import-queue";
import { cookbookSaveMaxBytes } from "@/modules/kitchen/cookbook/limits";
import { cookbookTitleMaxLength } from "@/modules/kitchen/cookbook/normalize";
import type { CookbookSaveResponse } from "@/modules/kitchen/cookbook/save-http";
import { cookbookBookTitle, cookbookRecipeTitle } from "@/modules/kitchen/cookbook/save-input";
import { recipeSourceBookMaxLength } from "@/modules/kitchen/validation";
import { instructionSteps, plural, prepTimeLabel, servingsLabel, ingredientCountLabel } from "./recipe-text";

export type CookbookSaved = { created: number; book: string; replayed: boolean };

const recipesLabel = (count: number) => `${count} ${plural(count, "przepis", "przepisy", "przepisów")}`;
const saveTooLarge = "Zaznaczone przepisy są za duże na jeden zapis. Odznacz część, zapisz, a resztę dodaj kolejnym importem.";

/**
 * The preview: every recipe found, new ones chosen, those the household already has (same title) not.
 * Titles can be corrected before saving; the save is one request, all or nothing.
 */
export function CookbookPreview({
  householdId, recipes, warnings, skipped, title, onTitle, requestKey, headingRef, partial, onBack, onSaved,
}: {
  householdId: string;
  recipes: CookbookImportedRecipe[];
  warnings: string[];
  skipped: string[];
  title: string;
  onTitle: (title: string) => void;
  requestKey: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Not every fragment is read yet (stopped at the limit, or paused). */
  partial: boolean;
  onBack: (() => void) | null;
  /** `keys`: the rows saved, so a partial import can drop them and keep the rest for later. */
  onSaved: (saved: CookbookSaved, keys: ReadonlySet<string>) => void;
}) {
  const rows = useMemo(() => cookbookPreviewRows(recipes), [recipes]);
  const [selected, setSelected] = useState(() => defaultCookbookSelection(rows));
  const [titles, setTitles] = useState<Map<string, string>>(() => new Map());
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; list?: string[] } | null>(null);
  const [invalidTitle, setInvalidTitle] = useState<string | null>(null);
  const [bookError, setBookError] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const visible = filterCookbookRows(rows, query, titles);
  const existing = rows.filter(({ recipe }) => recipe.existing).length;
  const chosen = rows.filter(({ key }) => selected.has(key)).length;
  const allVisibleChosen = visible.length > 0 && visible.every(({ key }) => selected.has(key));

  function toggle(key: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function toggleVisible() {
    setSelected((current) => {
      const next = new Set(current);
      for (const { key } of visible) {
        if (allVisibleChosen) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const book = cookbookBookTitle(title);
    setBookError(!book);
    if (!book) {
      formRef.current?.querySelector<HTMLInputElement>("[name=book]")?.focus();
      return;
    }
    const badTitle = rows.find(({ key, recipe }) => selected.has(key) && !cookbookRecipeTitle(titles.get(key) ?? recipe.title));
    setInvalidTitle(badTitle?.key ?? null);
    if (badTitle) {
      setQuery("");
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>(`[data-title-key="${CSS.escape(badTitle.key)}"]`)?.focus());
      return;
    }
    if (chosen === 0) {
      setError({ message: "Zaznacz co najmniej jeden przepis." });
      return;
    }
    const body = JSON.stringify(cookbookSaveBody({ rows, selected, titles, book, householdId, requestKey }));
    if (new Blob([body]).size > cookbookSaveMaxBytes) {
      setError({ message: saveTooLarge });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/przepisy/import/zapis", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      const answer = await response.json().catch(() => null) as CookbookSaveResponse | null;
      if (answer?.ok) {
        onSaved({ created: answer.created, book: answer.book, replayed: answer.replayed }, new Set(rows.filter(({ key }) => selected.has(key)).map(({ key }) => key)));
        return;
      }
      setError(answer ? { message: answer.error, list: answer.errors } : { message: "Nie udało się zapisać przepisów. Spróbuj ponownie." });
    } catch {
      setError({ message: "Brak połączenia z serwerem. Nic nie zostało zapisane — spróbuj ponownie." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} className="cookbook-preview" onSubmit={save} aria-labelledby="cookbook-preview-heading" noValidate>
      <div className="import-summary">
        <h2 id="cookbook-preview-heading" ref={headingRef} tabIndex={-1}>Podgląd</h2>
        <p>
          {recipesLabel(rows.length)}
          {existing > 0 && <> · {existing} już w książce przepisów</>}
          {" · "}zaznaczone: {chosen}
        </p>
      </div>

      <div className="form-panel field-stack cookbook-book">
        <label>
          Tytuł książki
          <input name="book" value={title} maxLength={recipeSourceBookMaxLength} required autoComplete="off"
            aria-invalid={bookError || undefined} aria-describedby={bookError ? "cookbook-book-error" : undefined}
            onChange={(event) => {
              onTitle(event.target.value);
              setBookError(false);
            }} />
        </label>
        {bookError && <p id="cookbook-book-error" className="form-error">Podaj tytuł książki (najwyżej {recipeSourceBookMaxLength} znaków).</p>}
        {partial && (
          <p className="cookbook-note" role="note">
            Nie wszystkie porcje są odczytane. Możesz zapisać to, co już jest{onBack ? " albo wrócić do odczytu" : ""}; brakujące przepisy dodasz po wznowieniu importu.
          </p>
        )}
        {skipped.length > 0 && <ul className="cookbook-skipped">{skipped.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        {warnings.length > 0 && (
          <details className="cookbook-warnings">
            <summary>Uwagi z odczytu ({warnings.length})</summary>
            <ul>{warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </details>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="panel recipe-empty">
          <h2>Nie znaleziono przepisów</h2>
          <p>Model nie rozpoznał przepisów w odczytanych stronach. Sprawdź zakres stron albo dodaj przepisy ręcznie.</p>
        </div>
      ) : (
        <section className="form-panel cookbook-list-panel" aria-label="Znalezione przepisy">
          <div className="cookbook-tools">
            <label className="recipe-search-field cookbook-filter">
              <span className="sr-only">Filtruj po tytule</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filtruj po tytule" autoComplete="off" />
            </label>
            <button type="button" className="secondary" onClick={toggleVisible} disabled={visible.length === 0}>
              {allVisibleChosen ? "Odznacz wszystkie" : "Zaznacz wszystkie"}{query.trim() ? " widoczne" : ""}
            </button>
          </div>
          {visible.length === 0 && <p className="cookbook-hint">Żaden tytuł nie pasuje do „{query}”.</p>}
          <ul className="cookbook-recipes">
            {visible.map(({ key, recipe, pageLabel }) => {
              const value = titles.get(key) ?? recipe.title;
              const invalid = invalidTitle === key;
              const steps = instructionSteps(recipe.instructions);
              return (
                <li key={key} className="cookbook-recipe" data-selected={selected.has(key) || undefined}>
                  <input type="checkbox" className="cookbook-check" checked={selected.has(key)} aria-label={`Dodaj: ${value}`}
                    onChange={(event) => toggle(key, event.target.checked)} />
                  <div className="cookbook-recipe-body">
                    <label className="cookbook-title-field">
                      <span className="sr-only">Tytuł przepisu</span>
                      <input value={value} maxLength={cookbookTitleMaxLength} data-title-key={key} autoComplete="off"
                        aria-invalid={invalid || undefined} aria-describedby={invalid ? `${key}-error` : undefined}
                        onChange={(event) => {
                          const next = event.target.value;
                          setTitles((current) => new Map(current).set(key, next));
                          if (invalid) setInvalidTitle(null);
                        }} />
                    </label>
                    {invalid && <p id={`${key}-error`} className="form-error">Podaj tytuł przepisu (najwyżej {cookbookTitleMaxLength} znaków).</p>}
                    <p className="cookbook-recipe-meta">
                      <span className="import-badge" data-kind={recipe.existing ? "existing" : "new"}>
                        {recipe.existing ? "już w książce przepisów" : "nowy"}
                      </span>
                      {pageLabel && <span>{pageLabel}</span>}
                      <span>{servingsLabel(recipe.servings)}</span>
                      {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
                      <span>{ingredientCountLabel(recipe.ingredients.length)}</span>
                    </p>
                    {recipe.existing && recipe.existing.title !== recipe.title && (
                      <p className="cookbook-hint">W książce przepisów jako „{recipe.existing.title}”.</p>
                    )}
                    {recipe.warnings.length > 0 && <ul className="cookbook-recipe-warnings">{recipe.warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>}
                    {(recipe.ingredients.length > 0 || steps.length > 0) && (
                      <details className="cookbook-details">
                        <summary>Składniki i kroki</summary>
                        {recipe.ingredients.length > 0 && (
                          <ul className="cookbook-ingredients">{recipe.ingredients.map((item, index) => <li key={index}>{item.line}</li>)}</ul>
                        )}
                        {steps.length > 0 && <ol className="cookbook-steps">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}
                      </details>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {error && (
        <div role="alert" className="import-errors">
          <p>{error.message}</p>
          {error.list && error.list.length > 0 && <ul>{error.list.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        </div>
      )}
      <div className="import-actions cookbook-save-actions">
        <button className="primary" disabled={saving || rows.length === 0}>
          {saving ? "Zapisuję…" : chosen > 0 ? `Dodaj ${recipesLabel(chosen)}` : "Zaznacz przepisy"}
        </button>
        {onBack && <button type="button" className="secondary" onClick={onBack} disabled={saving}>Wróć do odczytu</button>}
      </div>
    </form>
  );
}
