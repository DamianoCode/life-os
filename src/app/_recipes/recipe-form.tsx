"use client";

import Link from "next/link";
import { startTransition, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react";
import { createRecipeAction, updateRecipeAction, type FormState } from "@/modules/kitchen/actions";
import { parseIngredientLine, parseIngredientList, unitAbbreviations } from "@/modules/kitchen/ingredients";
import { ingredientUnits, unitLabels, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import type { LinkRecipeDraft } from "@/modules/kitchen/link/types";
import { PhotoField, type PhotoChoice } from "./photo-field";
import { setPhotoFields } from "./photo-image";
import { draftRows, ingredientRowsKey, type LinkField, type LinkSnapshot } from "./recipe-link-fill";
import { ingredientCountLabel, ingredientLine, quantityText } from "./recipe-text";
import { SaveMessage } from "./save-message";
import { useSaveAction } from "./use-save-action";
import { photoFields } from "@/modules/kitchen/photo/form-fields";

export type RecipeFormValues = {
  id: string;
  title: string;
  servings: number;
  prepMinutes: number | null;
  instructions: string;
  sourceUrl: string | null;
  sourceBook: string | null;
  sourcePage: number | null;
  photo: { id: string } | null;
  ingredients: { quantity: number | null; unit: IngredientUnit | null; name: string; note: string | null; usuallyAtHome: boolean }[];
};

/** What "Przepis z linku" needs from the form: its current values and a way to fill some of them. */
export type RecipeFormHandle = {
  snapshot: () => LinkSnapshot;
  fill: (fields: readonly LinkField[], recipe: LinkRecipeDraft) => void;
  focusTitle: () => void;
};

/**
 * `shoppingName` comes only from a link read ("masło" for "masła"); it is saved while the row's name is
 * still `shoppingFor` (the name it was read with), so a renamed row never keeps another product's alias.
 */
type Row = {
  key: number; quantity: string; unit: IngredientUnit | ""; name: string; note: string; usuallyAtHome: boolean;
  shoppingName: string | null; shoppingFor: string;
};
const failures = {
  failed: "Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie. To, co wpisano i wybrano, zostało na ekranie.",
  outdated: "Aplikacja została zaktualizowana. Skopiuj wpisany tekst, odśwież stronę i zapisz przepis jeszcze raz.",
};
type Field = keyof NonNullable<FormState["fieldErrors"]>;

/** A typed amount: "2", "0,5", "1/2", "1 1/2", "½". `undefined` when it is not a number. */
function readQuantity(text: string): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  const parsed = parseIngredientLine(`${value} x`);
  if (!parsed || parsed.quantity === null || parsed.unit !== null || parsed.name !== "x") return undefined;
  return parsed.quantity;
}

/** "400 ml mleko kokosowe" as typed so far: what a folded row says on a phone. */
const rowText = ({ quantity, unit, name }: Row) =>
  [quantity.trim(), unit && unitAbbreviations[unit], name.trim() || "składnik bez nazwy"].filter(Boolean).join(" ");

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <span id={id} className="form-error recipe-field-error">{message}</span> : null;
}

function ArrowIcon({ path }: { path: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
  );
}

/**
 * Add or edit a recipe. With JavaScript the ingredients are rows (amount, unit, name, note, "zwykle w domu")
 * that can be pasted in bulk, reordered and corrected; the rows travel as JSON in `ingredients`. On a phone a row is
 * folded to one line and opens its fields when tapped (several may be open, so none jumps away under the thumb).
 * Without JavaScript the same form shows one plain text field (`ingredientsText`, one ingredient per line)
 * that the server parses.
 */
export function RecipeForm({ householdId, recipe, cancelHref, ref }: {
  householdId: string;
  recipe?: RecipeFormValues;
  cancelHref: string;
  /** Only "Nowy przepis" passes it, for filling the form from a link. */
  ref?: Ref<RecipeFormHandle>;
}) {
  const { state, post, send, pending } = useSaveAction(recipe ? updateRecipeAction : createRecipeAction, failures);
  const [photo, setPhoto] = useState<PhotoChoice>({ kind: "keep" });
  /** The photo the last answer is about: its error says nothing about another one. */
  const [sentPhoto, setSentPhoto] = useState(photo);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const nextKey = useRef(0);
  /** The new recipe's id, the same for every try, so a save whose answer was lost is not repeated. One per household. */
  const newId = useRef<{ householdId: string; id: string } | null>(null);
  const toRow = (item: Omit<Row, "key" | "quantity" | "unit" | "note" | "shoppingName" | "shoppingFor"> & { quantity: number | null; unit: IngredientUnit | null; note: string | null }): Row => ({
    key: nextKey.current++, quantity: quantityText(item.quantity), unit: item.unit ?? "", name: item.name, note: item.note ?? "", usuallyAtHome: item.usuallyAtHome,
    shoppingName: null, shoppingFor: "",
  });
  const [rows, setRows] = useState<Row[]>(() => (recipe?.ingredients ?? []).map(toRow));
  const [enhanced, setEnhanced] = useState(false);
  const [paste, setPaste] = useState("");
  const [pasteNotice, setPasteNotice] = useState("");
  const [openRows, setOpenRows] = useState<ReadonlySet<number>>(new Set());
  const [quantityError, setQuantityError] = useState<number | null>(null);
  const pasteRef = useRef<HTMLDetailsElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const rowsRef = useRef(rows);
  const errors = state.fieldErrors ?? {};

  // The editor replaces the plain text field only once React runs in the browser.
  useEffect(() => setEnhanced(true), []);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // The basic fields are uncontrolled (the form also works without JavaScript), so a fill sets them in the DOM.
  useImperativeHandle(ref, () => {
    const field = (name: string) => formRef.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
    return {
      snapshot: () => ({
        title: field("title")?.value ?? "",
        servings: field("servings")?.value ?? "",
        prepMinutes: field("prepMinutes")?.value ?? "",
        sourceUrl: field("sourceUrl")?.value ?? "",
        instructions: field("instructions")?.value ?? "",
        ingredients: ingredientRowsKey(rowsRef.current),
      }),
      fill(fields, draft) {
        const text: Record<Exclude<LinkField, "ingredients">, string> = {
          title: draft.title,
          servings: String(draft.servings),
          prepMinutes: draft.prepMinutes === null ? "" : String(draft.prepMinutes),
          sourceUrl: draft.sourceUrl ?? "",
          instructions: draft.instructions,
        };
        for (const name of fields) {
          if (name === "ingredients") continue;
          const element = field(name);
          if (element) element.value = text[name];
        }
        if (fields.includes("ingredients")) {
          const next = draftRows(draft).map((row) => ({ ...row, key: nextKey.current++, unit: row.unit as Row["unit"], shoppingFor: row.name }));
          rowsRef.current = next;
          setRows(next);
          setQuantityError(null);
          setPasteNotice("");
        }
      },
      focusTitle: () => field("title")?.focus(),
    };
  }, []);

  const invalid = (field: Field) => errors[field] ? { "aria-invalid": true, "aria-describedby": `recipe-${field}-error` } : {};
  const update = (key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
    if (patch.quantity !== undefined && key === quantityError) setQuantityError(null);
  };
  const move = (index: number, by: -1 | 1) => setRows((current) => {
    const next = [...current];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    return next;
  });
  const remove = (key: number) => setRows((current) => current.filter((row) => row.key !== key));
  const setRowOpen = (key: number, open: boolean) => setOpenRows((current) => {
    const next = new Set(current);
    if (open) next.add(key);
    else next.delete(key);
    return next;
  });
  /** On a phone the row may still be folded, so its field takes focus once it is there. */
  const focusRow = (key: number, field: "name" | "quantity") => {
    setRowOpen(key, true);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLInputElement>(`[data-row="${key}"] input[data-field="${field}"]`)?.focus());
  };

  function addEmptyRow() {
    const row = toRow({ quantity: null, unit: null, name: "", note: null, usuallyAtHome: false });
    setRows((current) => [...current, row]);
    focusRow(row.key, "name");
  }

  function addPasted() {
    const parsed = parseIngredientList(paste, { recipeLine: true });
    if (parsed.length === 0) {
      setPasteNotice("Nie znaleziono składników. Wpisz każdy w osobnej linii, np. „200 g mąki”.");
      return;
    }
    const added = parsed.map((item) => toRow({ ...item, usuallyAtHome: false }));
    setRows((current) => [...current.filter((row) => row.name.trim() || row.quantity.trim() || row.note.trim()), ...added]);
    setPaste("");
    setPasteNotice(`Dodano ${ingredientCountLabel(added.length)}. Sprawdź je przed zapisaniem.`);
  }

  const ingredients = rows.map((row) => ({
    quantity: readQuantity(row.quantity) ?? null,
    unit: row.unit || null,
    name: row.name.trim(),
    note: row.note.trim() || null,
    usuallyAtHome: row.usuallyAtHome,
    ...(row.shoppingName && row.name.trim() === row.shoppingFor.trim() ? { shoppingName: row.shoppingName } : {}),
  }));

  function submit(event: FormEvent<HTMLFormElement>) {
    // Submitting by hand keeps everything typed in place when the server sends errors back.
    event.preventDefault();
    const wrong = rows.find((row) => row.name.trim() && readQuantity(row.quantity) === undefined);
    if (wrong) {
      setQuantityError(wrong.key);
      focusRow(wrong.key, "quantity");
      return;
    }
    const form = new FormData(event.currentTarget);
    if (photo.kind === "set") setPhotoFields(form, photo.prepared);
    else form.set(photoFields.change, photo.kind);
    if (!recipe) {
      if (newId.current?.householdId !== householdId) newId.current = { householdId, id: crypto.randomUUID() };
      form.set("newId", newId.current.id);
    }
    setSentPhoto(photo);
    startTransition(() => send(form));
  }

  const pasteOpen = rows.length === 0;

  return (
    <form ref={formRef} className="recipe-form" action={post} onSubmit={enhanced ? submit : undefined} noValidate={enhanced}
      aria-label={recipe ? "Edytuj przepis" : "Nowy przepis"}>
      <input type="hidden" name="householdId" value={householdId} />
      {recipe && <input type="hidden" name="id" value={recipe.id} />}
      <fieldset className="recipe-form-fields" disabled={pending}>
        <div className="panel recipe-form-basics">
          <div className="field-stack">
            <label className="recipe-form-title">Nazwa przepisu
              <input name="title" required maxLength={120} defaultValue={recipe?.title} placeholder="np. Placki z cukinii" {...invalid("title")} />
              <FieldError id="recipe-title-error" message={errors.title} />
            </label>
            <div className="recipe-form-row">
              <label>Porcje
                <input name="servings" type="number" inputMode="numeric" required min={1} max={50} step={1}
                  defaultValue={recipe?.servings ?? 4} {...invalid("servings")} />
                <FieldError id="recipe-servings-error" message={errors.servings} />
              </label>
              <label>Czas <span className="optional">(min)</span>
                <input name="prepMinutes" type="number" inputMode="numeric" min={1} max={1440} step={1}
                  defaultValue={recipe?.prepMinutes ?? ""} placeholder="np. 30" {...invalid("prepMinutes")} />
                <FieldError id="recipe-prepMinutes-error" message={errors.prepMinutes} />
              </label>
            </div>
            <label>Źródło <span className="optional">(adres strony, opcjonalnie)</span>
              <input name="sourceUrl" type="url" inputMode="url" maxLength={2000} defaultValue={recipe?.sourceUrl ?? ""}
                placeholder="https://" {...invalid("sourceUrl")} />
              <FieldError id="recipe-sourceUrl-error" message={errors.sourceUrl} />
            </label>
            <div className="recipe-form-row recipe-form-book">
              <label>Książka <span className="optional">(opcjonalnie)</span>
                <input name="sourceBook" maxLength={200} defaultValue={recipe?.sourceBook ?? ""} placeholder="Tytuł książki"
                  {...invalid("sourceBook")} />
                <FieldError id="recipe-sourceBook-error" message={errors.sourceBook} />
              </label>
              <label>Strona <span className="optional">(opcjonalnie)</span>
                <input name="sourcePage" type="number" inputMode="numeric" min={1} max={10000} step={1}
                  defaultValue={recipe?.sourcePage ?? ""} placeholder="np. 42" {...invalid("sourcePage")} />
                <FieldError id="recipe-sourcePage-error" message={errors.sourcePage} />
              </label>
            </div>
          </div>
          <PhotoField current={recipe?.photo ?? null} choice={photo} onChange={setPhoto} onPreparing={setPreparingPhoto} ready={enhanced} error={photo === sentPhoto ? errors.photo : undefined} />
        </div>

        <section className="panel recipe-editor" aria-labelledby="recipe-editor-heading">
          <div className="recipe-editor-head">
            <h2 id="recipe-editor-heading">Składniki</h2>
            {enhanced && rows.length > 0 && <span>{ingredientCountLabel(rows.length)}</span>}
          </div>
          {!enhanced ? (
            <label className="recipe-plain-ingredients">Składniki <span className="optional">— jeden w linii, np. „200 g mąki”</span>
              <textarea name="ingredientsText" rows={8} defaultValue={recipe?.ingredients.map(ingredientLine).join("\n")}
                {...invalid("ingredients")} />
            </label>
          ) : (
            <>
              <input type="hidden" name="ingredients" value={JSON.stringify(ingredients)} />
              <details ref={pasteRef} className="recipe-paste" open={pasteOpen || undefined}>
                <summary>
                  <ArrowIcon path="M9 4.5h6v3H9zM9 6H6.5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1H15M9 12h6M9 15.5h4" />
                  Wklej składniki
                </summary>
                <div className="field-stack recipe-paste-body">
                  <label>Lista składników <span className="optional">— jeden w linii</span>
                    <textarea rows={5} value={paste} onChange={(event) => { setPaste(event.target.value); setPasteNotice(""); }}
                      placeholder={"200 g mąki\n2 łyżki oliwy\nsól do smaku"} />
                  </label>
                  <button type="button" className="secondary" onClick={addPasted} disabled={!paste.trim()}>Rozpoznaj i dodaj</button>
                </div>
              </details>
              {pasteNotice && <p role="status" className="form-notice recipe-paste-notice">{pasteNotice}</p>}
              {rows.length > 0 && (
                <div className="ingredient-columns" aria-hidden="true">
                  <span>Ilość</span><span>Jednostka</span><span>Składnik</span><span>Uwagi</span><span>W domu</span>
                </div>
              )}
              <ol ref={listRef} className="ingredient-rows">
                {rows.map((row, index) => {
                  const n = index + 1;
                  const label = row.name.trim() || `nr ${n}`;
                  const wrongQuantity = quantityError === row.key;
                  const open = openRows.has(row.key);
                  const details = [row.note.trim(), row.usuallyAtHome && "zwykle w domu"].filter(Boolean).join(" · ");
                  return (
                    <li key={row.key} data-row={row.key} className="ingredient-row" data-open={open || undefined}>
                      <button type="button" className="ingredient-summary" aria-expanded={open} onClick={() => setRowOpen(row.key, !open)}>
                        <span className="ingredient-summary-text">
                          <span>{rowText(row)}</span>
                          {details && <small>{details}</small>}
                        </span>
                        <ArrowIcon path={open ? "m6 14.5 6-6 6 6" : "m6 9.5 6 6 6-6"} />
                      </button>
                      <label className="ingredient-quantity">
                        <span className="ingredient-label">Ilość</span><span className="sr-only"> składnika {n}</span>
                        <input data-field="quantity" inputMode="decimal" autoComplete="off" value={row.quantity}
                          aria-invalid={wrongQuantity || undefined} aria-describedby={wrongQuantity ? `quantity-error-${row.key}` : undefined}
                          onChange={(event) => update(row.key, { quantity: event.target.value })} />
                      </label>
                      <label className="ingredient-unit">
                        <span className="ingredient-label">Jednostka</span><span className="sr-only"> składnika {n}</span>
                        <select value={row.unit} onChange={(event) => update(row.key, { unit: event.target.value as Row["unit"] })}>
                          <option value="">—</option>
                          {ingredientUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
                        </select>
                      </label>
                      <label className="ingredient-name">
                        <span className="ingredient-label">Składnik</span><span className="sr-only"> {n}</span>
                        <input data-field="name" maxLength={120} autoComplete="off" value={row.name}
                          onChange={(event) => update(row.key, { name: event.target.value })} />
                      </label>
                      <label className="ingredient-note">
                        <span className="ingredient-label">Uwagi</span><span className="sr-only"> do składnika {n}</span>
                        <input maxLength={200} autoComplete="off" value={row.note} placeholder="np. posiekana"
                          onChange={(event) => update(row.key, { note: event.target.value })} />
                      </label>
                      <label className="ingredient-home">
                        <input type="checkbox" checked={row.usuallyAtHome}
                          onChange={(event) => update(row.key, { usuallyAtHome: event.target.checked })} />
                        <span>zwykle w domu</span><span className="sr-only"> ({label})</span>
                      </label>
                      <div className="ingredient-tools">
                        <button type="button" className="quiet" aria-label={`Przesuń wyżej: ${label}`} disabled={index === 0}
                          onClick={() => move(index, -1)}><ArrowIcon path="m6 14.5 6-6 6 6" /></button>
                        <button type="button" className="quiet" aria-label={`Przesuń niżej: ${label}`} disabled={index === rows.length - 1}
                          onClick={() => move(index, 1)}><ArrowIcon path="m6 9.5 6 6 6-6" /></button>
                        <button type="button" className="quiet ingredient-remove" aria-label={`Usuń składnik: ${label}`}
                          onClick={() => remove(row.key)}><ArrowIcon path="M6.5 6.5l11 11M17.5 6.5l-11 11" /></button>
                      </div>
                      {wrongQuantity && (
                        <span id={`quantity-error-${row.key}`} className="form-error ingredient-error">
                          Wpisz ilość liczbą, np. 2, 0,5 albo 1/2 — albo zostaw puste.
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
              {rows.length === 0 && <p className="recipe-editor-empty">Wklej wyżej listę składników albo dodaj je po jednym.</p>}
              <button type="button" className="secondary recipe-add-row" onClick={addEmptyRow}>
                <ArrowIcon path="M12 5v14M5 12h14" />Dodaj składnik
              </button>
            </>
          )}
          <FieldError id="recipe-ingredients-error" message={errors.ingredients} />
        </section>

        <div className="panel field-stack recipe-form-steps">
          <label>Przygotowanie <span className="optional">— każdy krok w osobnej linii</span>
            <textarea name="instructions" rows={9} maxLength={20000} defaultValue={recipe?.instructions}
              placeholder={"Wymieszaj mąkę z jajkami.\nSmaż na złoto z obu stron."} {...invalid("instructions")} />
            <FieldError id="recipe-instructions-error" message={errors.instructions} />
          </label>
        </div>
      </fieldset>
      <div className="recipe-form-actions">
        <SaveMessage state={state} />
        <button className="primary" disabled={pending || preparingPhoto}>{pending ? "Zapisywanie…" : recipe ? "Zapisz zmiany" : "Zapisz przepis"}</button>
        <Link className="quiet" href={cancelHref}>Anuluj</Link>
      </div>
    </form>
  );
}
