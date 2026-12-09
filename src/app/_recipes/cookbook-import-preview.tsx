"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  cookbookPreviewRows, cookbookSaveBody, defaultCookbookSelection, filterCookbookRows, type CookbookPreviewRow,
} from "@/modules/kitchen/cookbook/import-preview";
import type { CookbookImportedRecipe } from "@/modules/kitchen/cookbook/import-queue";
import type { CookbookPendingSave } from "@/modules/kitchen/cookbook/import-session";
import { cookbookSaveMaxBytes, cookbookSaveMaxRecipes } from "@/modules/kitchen/cookbook/limits";
import { itemNameKey } from "@/modules/kitchen/merge";
import { cookbookTitleMaxLength } from "@/modules/kitchen/cookbook/normalize";
import type { CookbookSaveResponse } from "@/modules/kitchen/cookbook/save-http";
import { cookbookBookTitle, cookbookRecipeTitle } from "@/modules/kitchen/cookbook/save-input";
import { recipeSourceBookMaxLength } from "@/modules/kitchen/validation";
import { instructionSteps, plural, prepTimeLabel, servingsLabel, ingredientCountLabel } from "./recipe-text";

export type CookbookSaved = { created: number; book: string; replayed: boolean };

const recipesLabel = (count: number) => `${count} ${plural(count, "przepis", "przepisy", "przepisów")}`;
const saveTooLarge = "Zaznaczone przepisy są za duże na jeden zapis. Odznacz część i zapisz: reszta zostanie w imporcie do kolejnego zapisu.";
const tooMany = `Jednym zapisem można dodać najwyżej ${cookbookSaveMaxRecipes} przepisów. Odznacz część i zapisz: reszta zostanie w imporcie do kolejnego zapisu.`;
const unclear = "Nie wiadomo, czy zapis doszedł (przerwane połączenie). „Ponów zapis” wyśle dokładnie te same przepisy: nic nie doda się dwa razy.";

type SaveError = { message: string; list?: string[] };

/**
 * The preview: every recipe found, new ones chosen, those the household already has (same title) not.
 * Titles can be corrected before saving; the save is one request, all or nothing.
 *
 * A save sent without a clear answer is kept (`pending`, also over a reload) and can only be sent again
 * as it was, so a lost answer never turns into a different save under the same key, and the progress
 * drops exactly the recipes that request carried.
 */
export function CookbookPreview({
  householdId, recipes, warnings, title, onTitle, titles: savedTitles, onTitleChange, pending, onPending, requestKey, onKeyReused,
  headingRef, left, onBack, onSaved,
}: {
  householdId: string;
  recipes: CookbookImportedRecipe[];
  warnings: string[];
  title: string;
  onTitle: (title: string) => void;
  /** Titles as corrected, by row key; kept in the tab. */
  titles: Record<string, string>;
  onTitleChange: (key: string, title: string) => void;
  pending: CookbookPendingSave | null;
  onPending: (pending: CookbookPendingSave | null) => void;
  requestKey: string;
  /** The key was used before for other recipes: the screen takes a new one. */
  onKeyReused: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Fragments not read yet (failed ones included). */
  left: number;
  onBack: (() => void) | null;
  onSaved: (saved: CookbookSaved, recipes: CookbookImportedRecipe[]) => void;
}) {
  const rows = useMemo(() => cookbookPreviewRows(recipes), [recipes]);
  // A save waiting for its answer shows what it carries.
  const [selected, setSelected] = useState(() => (pending ? new Set(pending.keys) : defaultCookbookSelection(rows)));
  const titles = useMemo(() => new Map(Object.entries(savedTitles)), [savedTitles]);
  /** Rows whose title the household has now, found by the save (another tab, an edited title): key → existing title. */
  const [conflicts, setConflicts] = useState<Map<string, string>>(() => new Map());
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<SaveError | null>(pending ? { message: unclear } : null);
  const [invalidTitle, setInvalidTitle] = useState<string | null>(null);
  const [bookError, setBookError] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const visible = useMemo(() => filterCookbookRows(rows, deferredQuery, titles), [rows, deferredQuery, titles]);
  const existing = rows.filter(({ key, recipe }) => recipe.existing || conflicts.has(key)).length;
  const chosen = rows.filter(({ key }) => selected.has(key)).length;
  const allVisibleChosen = visible.length > 0 && visible.every(({ key }) => selected.has(key));
  const frozen = pending !== null;

  // Stable callbacks, so a row re-renders only when its own props change.
  const toggle = useCallback((key: string, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const titleChange = useRef(onTitleChange);
  useEffect(() => {
    titleChange.current = onTitleChange;
  });
  const changeTitle = useCallback((key: string, value: string) => {
    titleChange.current(key, value);
    setInvalidTitle((current) => (current === key ? null : current));
  }, []);
  const positions = useMemo(() => new Map(rows.map(({ key }, index) => [key, index])), [rows]);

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

  /** Sends exactly what `request` describes and settles the progress only for that. */
  async function send(request: CookbookPendingSave) {
    const keys = new Set(request.keys);
    const sent = rows.filter(({ key }) => keys.has(key));
    const body = JSON.stringify(cookbookSaveBody({
      rows: sent, selected: keys, titles: new Map(Object.entries(request.titles)), book: request.book, householdId,
      requestKey: request.requestKey, allowDuplicates: new Set(request.allowDuplicates),
    }));
    if (new Blob([body]).size > cookbookSaveMaxBytes) {
      setError({ message: saveTooLarge });
      return;
    }
    setSaving(true);
    setError(null);
    let answer: CookbookSaveResponse | null;
    let status: number;
    try {
      const response = await fetch("/przepisy/import/zapis", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      status = response.status;
      answer = await response.json().catch(() => null) as CookbookSaveResponse | null;
    } catch {
      // The request may have reached the server: the same save is kept to be sent again, nothing else.
      onPending(request);
      setError({ message: unclear });
      setSaving(false);
      return;
    }
    setSaving(false);
    if (!answer) {
      // Not our answer: a proxy's error page. A gateway error (5xx) may come after the save went through; anything
      // else (e.g. a proxy's 413) did not reach the save, so nothing is frozen.
      if (status >= 500) {
        onPending(request);
        setError({ message: unclear });
      } else {
        setError({ message: "Nie udało się zapisać przepisów. Nic nie zostało zapisane — spróbuj ponownie." });
      }
      return;
    }
    onPending(null);
    if (answer.ok) {
      onSaved({ created: answer.created, book: answer.book, replayed: answer.replayed }, sent.map(({ recipe }) => recipe));
      return;
    }
    if (answer.code === "key_reused") onKeyReused();
    if (answer.code === "duplicates" && answer.duplicates) {
      const found = new Map(answer.duplicates.map(({ title: duplicate, existing: match }) => [itemNameKey(duplicate), match]));
      const marked = new Map(conflicts);
      for (const { key, recipe } of sent) {
        const match = found.get(itemNameKey(request.titles[key] ?? recipe.title));
        if (match !== undefined) marked.set(key, match);
      }
      setConflicts(marked);
      setSelected((current) => new Set([...current].filter((key) => !marked.has(key) || request.allowDuplicates.includes(key))));
      setError({ message: answer.error, list: answer.duplicates.map(({ title: duplicate, existing: match }) => (duplicate === match ? duplicate : `${duplicate} (jest jako „${match}”)`)) });
      return;
    }
    setError({ message: answer.error, list: answer.errors });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      await send(pending);
      return;
    }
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
      const index = positions.get(badTitle.key) ?? 0;
      requestAnimationFrame(() => document.getElementById(`cookbook-title-${index}`)?.focus());
      return;
    }
    if (chosen === 0) {
      setError({ message: "Zaznacz co najmniej jeden przepis." });
      return;
    }
    if (chosen > cookbookSaveMaxRecipes) {
      setError({ message: tooMany });
      return;
    }
    const chosenRows = rows.filter(({ key }) => selected.has(key));
    await send({
      requestKey,
      keys: chosenRows.map(({ key }) => key),
      titles: Object.fromEntries(chosenRows.map(({ key, recipe }) => [key, titles.get(key) ?? recipe.title])),
      book,
      // Chosen although the household has the title: the person saves them as separate recipes on purpose.
      allowDuplicates: chosenRows.filter(({ key, recipe }) => recipe.existing || conflicts.has(key)).map(({ key }) => key),
    });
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

      <fieldset className="cookbook-fields" disabled={frozen || saving}>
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
          {left > 0 && (
            <p className="cookbook-note" role="note">
              Nie wszystkie porcje są odczytane ({left} {plural(left, "porcja czeka", "porcje czekają", "porcji czeka")} na odczyt albo ponowienie).
              Możesz zapisać to, co już jest; import zostanie otwarty, dopóki go nie zakończysz.
            </p>
          )}
          {warnings.length > 0 && (
            <details className="cookbook-warnings">
              <summary>Uwagi z odczytu ({warnings.length})</summary>
              <ul>{warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>
            </details>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="panel recipe-empty">
            <h2>Nie ma przepisów do zapisania</h2>
            <p>Model nie rozpoznał przepisów w odczytanych stronach albo wszystkie są już zapisane.</p>
          </div>
        ) : (
          <section className="form-panel cookbook-list-panel" aria-label="Znalezione przepisy">
            <div className="cookbook-tools">
              <label className="recipe-search-field cookbook-filter">
                <span className="sr-only">Filtruj po tytule</span>
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filtruj po tytule" autoComplete="off" />
              </label>
              <button type="button" className="secondary" onClick={toggleVisible} disabled={visible.length === 0}>
                {allVisibleChosen ? "Odznacz wszystkie" : "Zaznacz wszystkie"}{deferredQuery.trim() ? " widoczne" : ""}
              </button>
            </div>
            {visible.length === 0 && <p className="cookbook-hint">Żaden tytuł nie pasuje do „{deferredQuery}”.</p>}
            <ul className="cookbook-recipes">
              {visible.map((row) => (
                <PreviewRow key={row.key} row={row} index={positions.get(row.key) ?? 0} value={titles.get(row.key) ?? row.recipe.title}
                  selected={selected.has(row.key)} invalid={invalidTitle === row.key} conflict={conflicts.get(row.key) ?? null}
                  onToggle={toggle} onTitle={changeTitle} />
              ))}
            </ul>
          </section>
        )}
      </fieldset>

      {error && (
        <div role="alert" className="import-errors">
          <p>{error.message}</p>
          {error.list && error.list.length > 0 && <ul>{error.list.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        </div>
      )}
      <div className="import-actions cookbook-save-actions">
        <button className="primary" disabled={saving || (!frozen && rows.length === 0)}>
          {saving ? "Zapisuję…" : frozen ? "Ponów zapis" : chosen > 0 ? `Dodaj ${recipesLabel(chosen)}` : "Zaznacz przepisy"}
        </button>
        {onBack && <button type="button" className="secondary" onClick={onBack} disabled={saving || frozen}>Wróć do odczytu</button>}
      </div>
    </form>
  );
}

type RowProps = {
  row: CookbookPreviewRow;
  /** Position in the whole list, for element ids (row keys hold spaces). */
  index: number;
  value: string;
  selected: boolean;
  invalid: boolean;
  /** The household's title this one matches, found by the last save. */
  conflict: string | null;
  onToggle: (key: string, on: boolean) => void;
  onTitle: (key: string, value: string) => void;
};

/** One recipe: re-rendered only when its own props change, so typing in one title does not redraw hundreds. */
const PreviewRow = memo(function PreviewRow({ row, index, value, selected, invalid, conflict, onToggle, onTitle }: RowProps) {
  const { key, recipe, pageLabel } = row;
  const [open, setOpen] = useState(false);
  const known = recipe.existing ? recipe.existing.title : conflict;
  const errorId = `cookbook-title-error-${index}`;
  return (
    <li className="cookbook-recipe" data-selected={selected || undefined}>
      <label className="cookbook-check">
        <input type="checkbox" checked={selected} aria-label={`Dodaj: ${value}`} onChange={(event) => onToggle(key, event.target.checked)} />
      </label>
      <div className="cookbook-recipe-body">
        <label className="cookbook-title-field">
          <span className="sr-only">Tytuł przepisu</span>
          <input id={`cookbook-title-${index}`} value={value} maxLength={cookbookTitleMaxLength} autoComplete="off"
            aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
            onChange={(event) => onTitle(key, event.target.value)} />
        </label>
        {invalid && <p id={errorId} className="form-error">Podaj tytuł przepisu (najwyżej {cookbookTitleMaxLength} znaków).</p>}
        <p className="cookbook-recipe-meta">
          <span className="import-badge" data-kind={known !== null ? "existing" : "new"}>
            {known !== null ? "już w książce przepisów" : "nowy"}
          </span>
          {pageLabel && <span>{pageLabel}</span>}
          <span>{servingsLabel(recipe.servings)}</span>
          {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
          <span>{ingredientCountLabel(recipe.ingredients.length)}</span>
        </p>
        {known !== null && known !== value && <p className="cookbook-hint">W książce przepisów jako „{known}”. Zaznaczony zapisze się jako osobny przepis.</p>}
        {recipe.warnings.length > 0 && <ul className="cookbook-recipe-warnings">{recipe.warnings.map((item, warning) => <li key={warning}>{item}</li>)}</ul>}
        {(recipe.ingredients.length > 0 || recipe.instructions.trim()) && (
          <details className="cookbook-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>Składniki i kroki</summary>
            {/* Built only when opened: hundreds of closed rows stay light. */}
            {open && <RecipeDetails recipe={recipe} />}
          </details>
        )}
      </div>
    </li>
  );
});

function RecipeDetails({ recipe }: { recipe: CookbookImportedRecipe }) {
  const steps = instructionSteps(recipe.instructions);
  return (
    <>
      {recipe.ingredients.length > 0 && (
        <ul className="cookbook-ingredients">{recipe.ingredients.map((item, index) => <li key={index}>{item.line}</li>)}</ul>
      )}
      {steps.length > 0 && <ol className="cookbook-steps">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}
    </>
  );
}
