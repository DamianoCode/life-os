"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import {
  commitMealPlanImportAction, previewMealPlanImportAction, type MealPlanImportCommitState, type MealPlanImportPreviewState,
} from "@/modules/meal-plan/actions";
import { mealSlots } from "@/modules/meal-plan/vocabulary";
import { weekDays, weekOf } from "@/modules/meal-plan/week";
import { plural, servingsLabel, ingredientCountLabel } from "../_recipes/recipe-text";
import { StrokeIcon } from "../icons";
import { dayLabel, slotLabels, weekLabel } from "./plan-text";

type Preview = NonNullable<MealPlanImportPreviewState["preview"]>;
type PreviewMeal = Preview["days"][number]["meals"][number];

/** The server refuses more anyway; checking first spares a large upload (only with JavaScript). */
const maxBytes = 256 * 1024;
const dishesLabel = (count: number) => `${count} ${plural(count, "danie", "dania", "dań")}`;

/**
 * Import of a week (or two) of meals from a `life-os/jadlospis` JSON file: upload or paste → preview → confirm.
 * Each step is a plain form post, so the whole flow also works without JavaScript. The commit state stands on
 * its own: without JavaScript the page comes back from a commit without the preview it was made from.
 */
export function MealPlanImport({ householdId, importHref, planHref }: { householdId: string; importHref: string; planHref: string }) {
  const [previewState, previewAction, previewing] = useActionState(previewMealPlanImportAction, { requestKey: "" } satisfies MealPlanImportPreviewState);
  const [commitState, commitAction, committing] = useActionState(commitMealPlanImportAction, {} satisfies MealPlanImportCommitState);

  if (commitState.notice && !commitState.error) {
    return <ImportDone notice={commitState.notice} weeks={commitState.weeks ?? []} planHref={planHref} importHref={importHref} />;
  }
  if (previewState.preview) {
    return (
      <ImportPreview key={previewState.requestKey} householdId={householdId} preview={previewState.preview}
        raw={previewState.raw ?? ""} requestKey={previewState.requestKey} action={commitAction} pending={committing}
        error={commitState.error} importHref={importHref} />
    );
  }
  return (
    <ImportSource householdId={householdId} action={previewAction} pending={previewing}
      error={previewState.error ?? commitState.error} errors={previewState.errors} />
  );
}

function ImportErrors({ error, errors }: { error?: string; errors?: string[] }) {
  if (!error && !errors?.length) return null;
  return (
    <div role="alert" className="import-errors">
      <p>{error ?? "Plik ma błędy. Popraw je i spróbuj ponownie:"}</p>
      {errors && errors.length > 0 && <ul>{errors.map((item, index) => <li key={index}>{item}</li>)}</ul>}
    </div>
  );
}

function ImportSource({ householdId, action, pending, error, errors }: {
  householdId: string;
  action: (form: FormData) => void;
  pending: boolean;
  error?: string;
  errors?: string[];
}) {
  // Controlled, so a pasted text survives the form reset after a refused preview.
  const [json, setJson] = useState("");
  const [tooLarge, setTooLarge] = useState(false);

  function check(event: FormEvent<HTMLFormElement>) {
    const file = new FormData(event.currentTarget).get("file");
    const large = file instanceof File && file.size > maxBytes;
    setTooLarge(large);
    if (large) event.preventDefault();
  }

  return (
    <form action={action} onSubmit={check} className="form-panel field-stack import-source" aria-label="Plik jadłospisu">
      <input type="hidden" name="householdId" value={householdId} />
      <p className="import-lead">
        Wgraj plik JSON w formacie <code>life-os/jadlospis</code> (na przykład z piątkowego zadania w ChatGPT) albo wklej jego treść.
        Przed zapisem zobaczysz podgląd tygodnia.
      </p>
      <label>
        Plik JSON
        <input type="file" name="file" accept=".json,application/json" className="import-file" onChange={() => setTooLarge(false)} />
      </label>
      <p className="import-or" aria-hidden="true"><span>albo</span></p>
      <label>
        Wklej JSON <small>(gdy wybierzesz plik, to pole jest pomijane)</small>
        <textarea name="json" rows={8} value={json} onChange={(event) => setJson(event.target.value)} spellCheck={false}
          className="import-json" placeholder={'{ "format": "life-os/jadlospis", "version": 1, … }'} />
      </label>
      {tooLarge ? <ImportErrors error="Plik może mieć najwyżej 256 KB." /> : <ImportErrors error={error} errors={errors} />}
      <div className="import-actions">
        <button className="primary" disabled={pending}>{pending ? "Sprawdzam…" : "Pokaż podgląd"}</button>
      </div>
      <p className="import-help">Opis formatu i gotowe polecenie dla ChatGPT są w pliku <code>docs/jadlospis-format.md</code>.</p>
    </form>
  );
}

function RecipeBadge({ recipe }: { recipe: PreviewMeal["recipe"] }) {
  if (recipe.kind === "new") return <span className="import-badge" data-kind="new">nowy przepis</span>;
  if (recipe.kind === "existing") return <span className="import-badge" data-kind="existing">z książki przepisów</span>;
  return <span className="import-badge" data-kind="none">bez przepisu</span>;
}

function ImportPreview({ householdId, preview, raw, requestKey, action, pending, error, importHref }: {
  householdId: string;
  preview: Preview;
  raw: string;
  requestKey: string;
  action: (form: FormData) => void;
  pending: boolean;
  error?: string;
  importHref: string;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);

  const meals = preview.days.reduce((sum, { meals }) => sum + meals.length, 0);
  const toCreate = preview.newRecipes.filter(({ existingMatch }) => !existingMatch);
  const matched = preview.newRecipes.filter(({ existingMatch }) => existingMatch);
  const weeks = preview.weeks.map((week) => ({
    week, days: preview.days.filter(({ date }) => weekOf(date) === week).sort((a, b) => a.date.localeCompare(b.date)),
  }));

  return (
    <form action={action} className="import-preview" aria-label="Podgląd importu">
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="requestKey" value={requestKey} />
      <input type="hidden" name="raw" value={raw} />
      <div className="import-summary">
        <h2 ref={headingRef} tabIndex={-1}>Podgląd</h2>
        <p>
          {preview.days.length} {plural(preview.days.length, "dzień", "dni", "dni")} · {dishesLabel(meals)}
          {toCreate.length > 0 && <> · {toCreate.length} {plural(toCreate.length, "nowy przepis", "nowe przepisy", "nowych przepisów")}</>}
        </p>
      </div>

      {weeks.map(({ week, days }) => (
        <section key={week} className="import-week" aria-label={`Tydzień ${weekLabel(weekDays(week))}`}>
          <h3>{weekLabel(weekDays(week))}</h3>
          <ol className="import-days">
            {days.map(({ date, meals }) => (
              <li key={date} className="import-day">
                <h4>{dayLabel(date)}</h4>
                {meals.length === 0 ? <p className="import-day-empty">Bez dań</p> : mealSlots.map((slot) => {
                  const inSlot = meals.filter((meal) => meal.slot === slot);
                  if (inSlot.length === 0) return null;
                  return (
                    <div key={slot} className="import-slot">
                      <p className="import-slot-label">{slotLabels[slot]}</p>
                      <ul>
                        {inSlot.map((meal, index) => (
                          <li key={index} className="import-meal">
                            <strong>{meal.title}</strong>
                            <span className="import-meal-meta">
                              <RecipeBadge recipe={meal.recipe} />
                              <span>{servingsLabel(meal.servings)}</span>
                            </span>
                            {meal.note && <span className="import-meal-note">{meal.note}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </li>
            ))}
          </ol>
        </section>
      ))}

      {(toCreate.length > 0 || matched.length > 0) && (
        <fieldset className="form-panel import-panel">
          <legend>{toCreate.length > 0 ? "Nowe przepisy" : "Przepisy z pliku"}</legend>
          {toCreate.length > 0 && (
            <>
              <p className="import-panel-hint">
                Zaznaczone przepisy trafią do książki przepisów. Dania z odznaczonego przepisu zapiszą się jako same nazwy, bez składników.
              </p>
              <ul className="import-recipes">
                {toCreate.map((recipe) => (
                  <li key={recipe.key}>
                    <label>
                      <input type="checkbox" name="create" value={recipe.key} defaultChecked />
                      <span>
                        <strong>{recipe.title}</strong>
                        <small>{ingredientCountLabel(recipe.ingredientCount)} · {servingsLabel(recipe.servings)}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          {matched.length > 0 && (
            <>
              {toCreate.length > 0 && <p className="import-matched-heading">Już w książce przepisów</p>}
              <ul className="import-matched">
                {matched.map(({ key, title, existingMatch }) => (
                  <li key={key}>
                    <strong>{title}</strong>
                    <small>
                      {existingMatch!.title === title ? "Jest już w książce przepisów" : `Jest już w książce przepisów jako „${existingMatch!.title}”`};
                      {" "}dania użyją tego przepisu.
                    </small>
                  </li>
                ))}
              </ul>
            </>
          )}
        </fieldset>
      )}

      {preview.conflicts.length > 0 ? (
        <fieldset className="form-panel import-panel">
          <legend>W tych dniach są już dania</legend>
          <ul className="import-conflicts">
            {preview.conflicts.map(({ date, count }) => <li key={date}>{dayLabel(date)}: {dishesLabel(count)}</li>)}
          </ul>
          <div className="import-modes">
            <label><input type="radio" name="mode" value="append" defaultChecked /><span>Dopisz do istniejących dań</span></label>
            <label><input type="radio" name="mode" value="replace" /><span>Zastąp dania w tych dniach</span></label>
          </div>
        </fieldset>
      ) : <input type="hidden" name="mode" value="append" />}

      <ImportErrors error={error} />
      <div className="import-actions">
        <button className="primary" disabled={pending}>{pending ? "Zapisuję…" : "Zatwierdź import"}</button>
        <a className="secondary import-back" href={importHref}>Wróć</a>
      </div>
    </form>
  );
}

function ImportDone({ notice, weeks, planHref, importHref }: { notice: string; weeks: string[]; planHref: string; importHref: string }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);
  return (
    <section className="form-panel import-done" aria-labelledby="import-done-heading">
      <span className="recipe-empty-icon" aria-hidden="true"><StrokeIcon size={24}><path d="m5 12.5 4.5 4.5L19 7.5" /></StrokeIcon></span>
      <h2 id="import-done-heading" ref={headingRef} tabIndex={-1}>Import zakończony</h2>
      <p role="status" className="form-notice">{notice}</p>
      <div className="import-actions">
        {weeks.length > 0 ? weeks.map((week, index) => (
          <a key={week} className={index === 0 ? "primary" : "secondary"} href={`${planHref}&tydzien=${week}`}>
            Otwórz tydzień {weekLabel(weekDays(week))}
          </a>
        )) : <a className="primary" href={planHref}>Otwórz jadłospis</a>}
        <a className="secondary" href={importHref}>Importuj kolejny plik</a>
      </div>
    </section>
  );
}
