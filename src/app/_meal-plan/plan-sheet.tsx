"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { mealSlots, type MealSlot } from "@/modules/meal-plan/vocabulary";
import { ServingsStepper } from "../_recipes/recipe-servings";
import { servingsLabel } from "../_recipes/recipe-text";
import { FreeDishThumb, RecipeThumb } from "../_recipes/recipe-thumb";
import { StrokeIcon } from "../icons";
import { cellEntries, entryTitle, type PlanEntry, type PlanRecipe } from "./plan-state";
import { cellLabel, dayLabel, dayNumber, shortWeekdayLabel, slotLabels } from "./plan-text";
import { RecipePreviewBody, useRecipePreview } from "./recipe-preview";
import { currentOpener } from "../opener";

export type Dish = { kind: "recipe"; recipe: PlanRecipe } | { kind: "free" };

/** What the board does for the sheets; each call is optimistic and reports its own failure. */
export type PlanApi = {
  add(dish: { recipeId: string | null; title: string; servings: number; photoId: string | null }, day: string, slot: MealSlot, index?: number): void;
  /** `focus`: where focus goes afterwards (the dish's menu by default; `null` leaves it, as after a mouse drag). */
  move(entry: PlanEntry, day: string, slot: MealSlot, index: number, focus?: "menu" | "handle" | null): void;
  update(entry: PlanEntry, change: { servings?: number; note?: string | null; title?: string }): void;
  remove(entry: PlanEntry): void;
};

const fold = (value: string) => value.toLocaleLowerCase("pl").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");

/** Recipes whose title contains the search text, ignoring case and Polish letters. */
export function filterRecipes(recipes: readonly PlanRecipe[], search: string): PlanRecipe[] {
  const term = fold(search.trim());
  return term ? recipes.filter(({ title }) => fold(title).includes(term)) : [...recipes];
}

/**
 * A modal sheet: a drawer from the right on wide screens, rising from the bottom on phones. Native <dialog>, so
 * focus stays inside, Escape closes it and the page behind is inert. While it is open the board is not refreshed.
 */
export function Sheet({ title, subtitle, wide, onClose, onBack, children }: {
  title: string;
  subtitle?: string;
  /** Room for reading: a recipe rather than a form. */
  wide?: boolean;
  onClose: () => void;
  /** Shows "‹ Wróć" in place of the handle row's left side. */
  onBack?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = currentOpener();
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      dialog?.close();
      // React has taken the dialog off the page by now, so the browser no longer gives the focus back by itself.
      if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // The next step replaces the button that led to it; without this the focus is nowhere and nothing says what is shown now.
  // Safari does not focus a clicked button; there it is the dialog that has the focus.
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement === ref.current) headingRef.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <dialog ref={ref} className={wide ? "plan-sheet plan-sheet-wide" : "plan-sheet"} aria-labelledby={titleId} data-pause-refresh
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="plan-sheet-body">
        <div className="plan-sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          {onBack && (
            <button type="button" className="quiet plan-sheet-back" onClick={onBack}>
              <StrokeIcon size={18}><path d="m14.5 6-6 6 6 6" /></StrokeIcon>Wróć
            </button>
          )}
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>{title}</h2>
          <button type="button" className="quiet plan-sheet-close" onClick={onClose}>Zamknij</button>
          {subtitle && <p className="plan-sheet-subtitle">{subtitle}</p>}
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** "Dzień" and "Posiłek" as two rows of chips (radio buttons): the phone and keyboard way to pick a cell. */
export function PlacePicker({ days, today, day, slot, onChange }: {
  days: readonly string[];
  today: string;
  day: string;
  slot: MealSlot;
  onChange: (day: string, slot: MealSlot) => void;
}) {
  const name = useId();
  return (
    <div className="plan-place">
      <fieldset className="plan-place-days">
        <legend>Dzień</legend>
        <div>
          {days.map((item) => (
            <label key={item} className="plan-chip plan-day-chip" data-today={item === today || undefined}>
              <input type="radio" name={`${name}-day`} value={item} checked={item === day} aria-label={dayLabel(item)}
                onChange={() => onChange(item, slot)} />
              <span aria-hidden="true"><small>{shortWeekdayLabel(item)}</small>{dayNumber(item)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="plan-place-slots">
        <legend>Posiłek</legend>
        <div>
          {mealSlots.map((item) => (
            <label key={item} className="plan-chip">
              <input type="radio" name={`${name}-slot`} value={item} checked={item === slot} onChange={() => onChange(day, item)} />
              <span>{slotLabels[item]}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export type AddSheetState = {
  /** Which dish is picked; `null` starts with the list of recipes. */
  dish: Dish | null;
  day: string;
  slot: MealSlot;
  /** Where in the cell (a drop between two dishes); `undefined` adds at the end. */
  index?: number;
  /** Opened from a cell's "+": the place is the point, so the sheet names it from the start. */
  fromCell?: boolean;
};

/**
 * "Dodaj danie": pick a recipe (or "Bez przepisu…" with a typed title), then "Dodaj do…" a day and a meal.
 * Opened from a cell, the place is already chosen; opened from a recipe card's "Dodaj do…", the dish is.
 */
export function AddSheet({ state, recipes, days, today, recipesHref, api, onClose }: {
  state: AddSheetState;
  recipes: readonly PlanRecipe[];
  days: readonly string[];
  today: string;
  recipesHref: string;
  api: PlanApi;
  onClose: () => void;
}) {
  const [dish, setDish] = useState(state.dish);
  const [search, setSearch] = useState("");
  const [place, setPlace] = useState({ day: state.day, slot: state.slot });
  const [title, setTitle] = useState("");
  const [servings, setServings] = useState(state.dish?.kind === "recipe" ? state.dish.recipe.servings : 2);
  const [titleError, setTitleError] = useState(false);
  const samePlace = place.day === state.day && place.slot === state.slot;

  function choose(next: Dish) {
    setDish(next);
    setServings(next.kind === "recipe" ? next.recipe.servings : 2);
  }

  if (!dish) {
    const found = filterRecipes(recipes, search);
    return (
      <Sheet title="Dodaj danie" subtitle={state.fromCell ? cellLabel(state.day, state.slot) : undefined} onClose={onClose}>
        <label className="plan-search">
          <span className="sr-only">Szukaj przepisu</span>
          <StrokeIcon size={18}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Szukaj przepisu"
            maxLength={120} autoComplete="off" />
        </label>
        <ul className="plan-pick-list" aria-label="Przepisy">
          <li>
            <button type="button" className="plan-pick plan-pick-free" onClick={() => choose({ kind: "free" })}>
              <FreeDishThumb />
              <span><strong>Bez przepisu…</strong><small>Wpisz nazwę, np. „Pizza na mieście”</small></span>
            </button>
          </li>
          {found.map((recipe) => (
            <li key={recipe.id}>
              <button type="button" className="plan-pick" onClick={() => choose({ kind: "recipe", recipe })}>
                <RecipeThumb photoId={recipe.photoId} />
                <span><strong>{recipe.title}</strong><small>{servingsLabel(recipe.servings)}</small></span>
                <StrokeIcon size={18}><path d="m9.5 6 6 6-6 6" /></StrokeIcon>
              </button>
            </li>
          ))}
        </ul>
        {recipes.length === 0 ? (
          <p className="plan-sheet-note">Nie ma jeszcze przepisów. <Link href={recipesHref}>Dodaj przepis</Link></p>
        ) : found.length === 0 && <p className="plan-sheet-note">Żaden przepis nie pasuje do „{search.trim()}”.</p>}
      </Sheet>
    );
  }

  function submit() {
    const name = dish!.kind === "recipe" ? dish!.recipe.title : title.trim();
    if (!name) {
      setTitleError(true);
      return;
    }
    api.add({ recipeId: dish!.kind === "recipe" ? dish!.recipe.id : null, title: name, servings, photoId: dish!.kind === "recipe" ? dish!.recipe.photoId : null },
      place.day, place.slot, samePlace ? state.index : undefined);
    onClose();
  }

  return (
    <Sheet title="Dodaj do…" subtitle={dish.kind === "recipe" ? dish.recipe.title : "Danie bez przepisu"} onClose={onClose}
      onBack={state.dish ? undefined : () => setDish(null)}>
      <form className="plan-sheet-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {dish.kind === "free" && (
          <label className="plan-field">Nazwa dania
            <input value={title} maxLength={120} autoComplete="off" required placeholder="np. Pizza na mieście"
              aria-invalid={titleError || undefined} onChange={(event) => { setTitle(event.target.value); setTitleError(false); }} />
          </label>
        )}
        {titleError && <p role="alert" className="form-error">Wpisz nazwę dania.</p>}
        <PlacePicker days={days} today={today} day={place.day} slot={place.slot} onChange={(day, slot) => setPlace({ day, slot })} />
        <div className="plan-sheet-servings">
          <span>Porcje</span>
          <ServingsStepper value={servings} onChange={setServings} label="Porcje w jadłospisie" outputLabel="Porcje" />
        </div>
        <button className="primary">Dodaj do jadłospisu</button>
        <p className="plan-sheet-note" aria-live="polite">{cellLabel(place.day, place.slot)}</p>
      </form>
    </Sheet>
  );
}

type EntryView = "recipe" | "menu" | "move" | "servings" | "note" | "title" | "delete";

/**
 * A planned dish: its recipe (`start="recipe"`), or its menu: move, reorder, servings, note, title (dish without a
 * recipe), open the recipe, delete.
 */
export function EntrySheet({ entry, start, error, entries, days, today, api, onClose }: {
  entry: PlanEntry;
  start: "recipe" | "menu";
  /** The week's message about a change that was not saved. */
  error: string;
  entries: readonly PlanEntry[];
  days: readonly string[];
  today: string;
  api: PlanApi;
  onClose: () => void;
}) {
  const [view, setView] = useState<EntryView>(start);
  const { loaded, retry } = useRecipePreview(start === "recipe" ? entry.recipeId : null);
  const [place, setPlace] = useState({ day: entry.day, slot: entry.slot });
  const [servings, setServings] = useState(entry.servings);
  const [note, setNote] = useState(entry.note ?? "");
  const [title, setTitle] = useState(entry.title);
  const [status, setStatus] = useState("");
  const name = entryTitle(entry);
  const cell = cellEntries(entries, entry.day, entry.slot);
  const index = cell.findIndex(({ id }) => id === entry.id);
  const subtitle = `${cellLabel(entry.day, entry.slot)} · ${servingsLabel(entry.servings)}`;
  const back = () => setView(start);

  function reorder(by: -1 | 1) {
    api.move(entry, entry.day, entry.slot, index + by);
    setStatus(by < 0 ? `Przesunięto wyżej: pozycja ${index} z ${cell.length}.` : `Przesunięto niżej: pozycja ${index + 2} z ${cell.length}.`);
  }

  const chooseServings = () => { setServings(entry.servings); setView("servings"); };

  if (view === "recipe") {
    return (
      <Sheet title={name} subtitle={subtitle} wide onClose={onClose}>
        <RecipePreviewBody entry={entry} loaded={loaded} error={error} onRetry={retry} onServings={chooseServings}
          onMove={() => { setPlace({ day: entry.day, slot: entry.slot }); setView("move"); }} />
      </Sheet>
    );
  }

  if (view === "move") {
    const same = place.day === entry.day && place.slot === entry.slot;
    return (
      <Sheet title="Przenieś" subtitle={name} onClose={onClose} onBack={back}>
        <form className="plan-sheet-form" onSubmit={(event) => {
          event.preventDefault();
          if (same) return;
          api.move(entry, place.day, place.slot, cellEntries(entries, place.day, place.slot).length);
          onClose();
        }}>
          <PlacePicker days={days} today={today} day={place.day} slot={place.slot} onChange={(day, slot) => setPlace({ day, slot })} />
          <button className="primary" disabled={same}>{same ? "Wybierz inny dzień lub posiłek" : `Przenieś: ${cellLabel(place.day, place.slot).toLowerCase()}`}</button>
        </form>
      </Sheet>
    );
  }

  if (view === "servings") {
    return (
      <Sheet title="Porcje" subtitle={name} onClose={onClose} onBack={back}>
        <form className="plan-sheet-form" onSubmit={(event) => {
          event.preventDefault();
          api.update(entry, { servings });
          // Back to the recipe: its amounts are what the servings were changed for.
          if (start === "recipe") back();
          else onClose();
        }}>
          <div className="plan-sheet-servings">
            <span>Porcje</span>
            <ServingsStepper value={servings} onChange={setServings} label="Porcje w jadłospisie" outputLabel="Porcje" />
          </div>
          <button className="primary" disabled={servings === entry.servings}>Zapisz porcje</button>
        </form>
      </Sheet>
    );
  }

  if (view === "note") {
    return (
      <Sheet title="Notatka" subtitle={name} onClose={onClose} onBack={back}>
        <form className="plan-sheet-form" onSubmit={(event) => {
          event.preventDefault();
          api.update(entry, { note: note.trim() || null });
          onClose();
        }}>
          <label className="plan-field">Notatka
            <textarea value={note} maxLength={200} rows={3} placeholder="np. podwójna porcja na jutro"
              onChange={(event) => setNote(event.target.value)} />
          </label>
          <p className="plan-sheet-note">{note.length}/200</p>
          <button className="primary">Zapisz notatkę</button>
        </form>
      </Sheet>
    );
  }

  if (view === "title") {
    return (
      <Sheet title="Nazwa dania" subtitle={name} onClose={onClose} onBack={back}>
        <form className="plan-sheet-form" onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim()) return;
          api.update(entry, { title: title.trim() });
          onClose();
        }}>
          <label className="plan-field">Nazwa dania
            <input value={title} maxLength={120} required autoComplete="off" onChange={(event) => setTitle(event.target.value)} />
          </label>
          <button className="primary" disabled={!title.trim()}>Zapisz nazwę</button>
        </form>
      </Sheet>
    );
  }

  if (view === "delete") {
    return (
      <Sheet title="Usuń z jadłospisu" subtitle={subtitle} onClose={onClose} onBack={back}>
        <div className="plan-confirm">
          <p>Usunąć „{name}” z jadłospisu? Domownicy też przestaną to widzieć. Przepis zostaje w książce.</p>
          <div className="plan-confirm-actions">
            <button type="button" className="danger" onClick={() => { api.remove(entry); onClose(); }}>Tak, usuń</button>
            <button type="button" className="quiet" onClick={back}>Anuluj</button>
          </div>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={name} subtitle={subtitle} onClose={onClose}>
      <ul className="plan-menu" aria-label={`Opcje: ${name}`}>
        <li><button type="button" onClick={() => setView("move")}>
          <StrokeIcon size={20}><path d="M4.5 12h15M15.5 8l4 4-4 4M8.5 8l-4 4 4 4" /></StrokeIcon>Przenieś…
        </button></li>
        {cell.length > 1 && (
          <>
            <li><button type="button" disabled={index <= 0} onClick={() => reorder(-1)}>
              <StrokeIcon size={20}><path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" /></StrokeIcon>Wyżej
            </button></li>
            <li><button type="button" disabled={index >= cell.length - 1} onClick={() => reorder(1)}>
              <StrokeIcon size={20}><path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" /></StrokeIcon>Niżej
            </button></li>
          </>
        )}
        <li><button type="button" onClick={chooseServings}>
          <StrokeIcon size={20}><path d="M8 4.5v6M5.5 4.5V9A2.5 2.5 0 0 0 8 11.5 2.5 2.5 0 0 0 10.5 9V4.5M8 11.5v8M16.5 19.5v-15c-2 1-3 3.5-3 7h3" /></StrokeIcon>
          Porcje<span className="plan-menu-value">{servingsLabel(entry.servings)}</span>
        </button></li>
        <li><button type="button" onClick={() => { setNote(entry.note ?? ""); setView("note"); }}>
          <StrokeIcon size={20}><path d="M6.5 4.5h8l3 3v12h-11zM9.5 11h5M9.5 14.5h5" /></StrokeIcon>
          Notatka<span className="plan-menu-value">{entry.note ? "jest" : "brak"}</span>
        </button></li>
        {!entry.recipeId && (
          <li><button type="button" onClick={() => { setTitle(entry.title); setView("title"); }}>
            <StrokeIcon size={20}><path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" /></StrokeIcon>Zmień nazwę
          </button></li>
        )}
        {entry.recipeId && entry.recipeTitle !== null && (
          <li><Link href={`/przepisy/${entry.recipeId}`}>
            <StrokeIcon size={20}><path d="M5 20.5h14M6.5 20.5c-1.5-2.5-2-5-2-8h15c0 3-.5 5.5-2 8M9 9c0-2 1.5-2 1.5-4M13.5 9c0-2 1.5-2 1.5-4" /></StrokeIcon>
            Otwórz przepis
          </Link></li>
        )}
        <li><button type="button" className="plan-menu-danger" onClick={() => setView("delete")}>
          <StrokeIcon size={20}><path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" /></StrokeIcon>Usuń
        </button></li>
      </ul>
      <p role="status" className="form-notice plan-sheet-status">{status}</p>
    </Sheet>
  );
}
