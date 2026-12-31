"use client";

import { Fragment, useActionState, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FormMessage } from "@/app/forms";
import { packageOf } from "@/modules/kitchen/amounts";
import { formatQuantity, unitAbbreviations } from "@/modules/kitchen/ingredients";
import { savePantryReviewAction, type PantryReviewState } from "@/modules/pantry/actions";
import { expiryStatus } from "@/modules/pantry/expiry";
import { groupPantry, type PantryProduct } from "@/modules/pantry/group";
import { pantryLocations } from "@/modules/pantry/vocabulary";
import { secondColumnStart } from "../_shopping/two-columns";
import type { PantryBatchData } from "./pantry-product";
import { expiryHint, expiryTone, packageText, pantryLocationLabels, quantityField } from "./pantry-text";
import type { PantryRowData } from "./pantry-row-data";

type Product = PantryProduct<PantryBatchData>;
type Conflict = NonNullable<PantryReviewState["conflicts"]>[number];

/**
 * One batch field as the form sends it: what is typed, and the quantity and revision it was typed against.
 * `saved` holds a just-saved value on screen until the page brings the row's new revision.
 */
type Field = { value: string; orig: string; rev: number; saved?: boolean };

/** "0,5" and "0.5" are the same amount; anything else that is not a number stays text. */
function amount(text: string): number | null {
  const trimmed = text.trim();
  return /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(trimmed) ? Number(trimmed.replace(",", ".")) : null;
}

/**
 * A row counts as a change only when the typed quantity differs from the one shown when the page was read.
 * An emptied field is no change, as the server reads it.
 */
function isChanged({ value, orig }: Field): boolean {
  if (value.trim() === orig.trim() || value.trim() === "") return false;
  const typed = amount(value);
  return typed === null || typed !== amount(orig);
}

const noSubscription = () => () => {};
/** False in the server render and before hydration: Wyzeruj, the count and the conflict choices need JavaScript. */
const useHydrated = () => useSyncExternalStore(noSubscription, () => true, () => false);

/**
 * The weekly check at the fridge: every batch, grouped by place like /zapasy, with its quantity in one form.
 * Fix several quantities, zero the used-up ones, write the missing ones and save once. A batch another member
 * changed meanwhile is not overwritten: the row shows the stored value and the user keeps theirs or mine.
 * A plain form posting a server action, so it saves without JavaScript too.
 */
export function PantryReview({ householdId, today, rows, requestKey }: {
  householdId: string;
  /** Warsaw calendar day of the request. */
  today: string;
  rows: readonly PantryRowData[];
  /** Idempotency key for the first save; every answer brings the key for the next one. */
  requestKey: string;
}) {
  const [state, action, pending] = useActionState(savePantryReviewAction, { requestKey });
  const [edits, setEdits] = useState<Record<string, Field>>({});
  const [additions, setAdditions] = useState("");
  const [resolved, setResolved] = useState<{ answer: PantryReviewState; ids: ReadonlySet<string> }>({ answer: state, ids: new Set() });
  const hydrated = useHydrated();
  const [deletedNames, setDeletedNames] = useState<Record<string, string>>({});
  const submitted = useRef<{ fields: Record<string, Field>; names: Record<string, string> }>({ fields: {}, names: {} });
  const answered = useRef(state);

  const resolvedIds = resolved.answer === state ? resolved.ids : new Set<string>();
  const conflicts = new Map((state.conflicts ?? []).filter(({ id }) => !resolvedIds.has(id)).map((conflict) => [conflict.id, conflict]));
  const deleted = (state.conflicts ?? []).filter(({ current }) => current === null);
  const deletedIds = new Set(deleted.map(({ id }) => id));

  const parsed = useMemo(() => rows.map((row) => ({ ...row, createdAt: new Date(row.createdAt) })), [rows]);
  const batches = parsed.filter(({ id }) => !deletedIds.has(id));

  /** The typed field of a row, or the stored quantity when it was not touched (or the page caught up with a save). */
  function fieldOf(batch: PantryBatchData): Field {
    const edit = edits[batch.id];
    if (edit && !(edit.saved && batch.revision !== edit.rev)) return edit;
    const text = quantityField(batch.quantity);
    return { value: text, orig: text, rev: batch.revision };
  }

  const fields = new Map(batches.map((batch) => [batch.id, fieldOf(batch)]));
  const changed = [...fields.values()].filter(isChanged).length;
  const toAdd = additions.split("\n").filter((line) => line.trim() !== "").length;
  const dirty = changed > 0 || toAdd > 0;

  useEffect(() => {
    if (state === answered.current) return;
    answered.current = state;
    const { fields: sent, names } = submitted.current;
    submitted.current = { fields: {}, names: {} };
    // A form the server refused (bad quantity, lost access) changed nothing: everything typed stays as it was.
    if (state.error && !state.conflicts?.length) return;
    const conflicting = new Set((state.conflicts ?? []).map(({ id }) => id));
    // Someone wrote the very value this user wanted: nothing to decide, the row just takes the stored version.
    const same = (state.conflicts ?? []).filter(({ mine, current }) => current !== null && current.quantity === mine);
    if (same.length > 0) setResolved({ answer: state, ids: new Set(same.map(({ id }) => id)) });
    setDeletedNames(Object.fromEntries((state.conflicts ?? []).filter(({ current }) => current === null)
      .flatMap(({ id }) => names[id] ? [[id, names[id]]] : [])));
    setEdits((current) => {
      const next = { ...current };
      for (const [id, field] of Object.entries(sent)) {
        if (conflicting.has(id) || !isChanged(field)) continue;
        // Saved: keep the value on screen, no longer a change, until the page brings the new revision.
        if (next[id]?.value === field.value) next[id] = { value: field.value, orig: field.value, rev: field.rev, saved: true };
      }
      for (const { id, current: stored } of state.conflicts ?? []) {
        if (stored === null) delete next[id];
        else if (same.some((conflict) => conflict.id === id)) {
          const text = quantityField(stored.quantity);
          next[id] = { value: text, orig: text, rev: stored.revision };
        }
      }
      return next;
    });
    setAdditions("");
    if (conflicting.size > same.length) {
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>(".pantry-review-conflict");
        first?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      });
    }
  }, [state]);

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function edit(batch: PantryBatchData, value: string) {
    setEdits((current) => ({ ...current, [batch.id]: { ...fieldOf(batch), value, saved: false } }));
  }

  function resolve(conflict: Conflict, keep: "theirs" | "mine") {
    const stored = conflict.current;
    if (!stored) return;
    const text = quantityField(stored.quantity);
    setEdits((current) => {
      const mine = current[conflict.id]?.value ?? quantityField(conflict.mine);
      return { ...current, [conflict.id]: { value: keep === "theirs" ? text : mine, orig: text, rev: stored.revision } };
    });
    setResolved({ answer: state, ids: new Set([...resolvedIds, conflict.id]) });
  }

  const products = groupPantry(batches, today);
  const inStock = products.filter(({ total }) => total > 0);
  const usedUp = products.filter(({ total }) => total <= 0);
  const sections = [
    ...pantryLocations.map((location) => ({
      key: location, title: pantryLocationLabels[location], products: inStock.filter((product) => product.location === location),
    })),
    { key: "skonczylo-sie", title: "Skończyło się", products: usedUp },
  ].filter(({ products: here }) => here.length > 0);
  const secondColumn = secondColumnStart(sections.map(({ products: here }) => here.reduce((rows, product) => rows + product.batches.length, 0)));

  return (
    <form action={action} className="shopping-layout pantry-review" aria-label="Przegląd zapasów"
      onSubmit={() => {
        submitted.current = { fields: Object.fromEntries(fields), names: Object.fromEntries(batches.map(({ id, name }) => [id, name])) };
      }}>
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="requestKey" value={state.requestKey} />
      <p className="pantry-review-lead">
        Popraw ilości tego, co widzisz, wyzeruj to, co się skończyło, i dopisz, czego brakuje. Wszystko zapisze się razem.
      </p>

      {deleted.length > 0 && (
        <div className="pantry-review-deleted" role="status">
          {deleted.map(({ id }) => deletedNames[id]
            ? <p key={id}>Ta partia została usunięta: <strong>{deletedNames[id]}</strong>.</p>
            : <p key={id}>Jedna z partii została w międzyczasie usunięta.</p>)}
        </div>
      )}

      <div className="panel shopping-board pantry-board pantry-review-board">
        {sections.length === 0 && <p className="shopping-done">Zapasy są puste. Dopisz niżej, co jest w domu.</p>}
        <div className="shopping-aisles" data-columns={secondColumn === null ? undefined : 2}>
          {sections.map(({ key, title, products: here }, index) => (
            <Fragment key={key}>
              {index === secondColumn && <div className="shopping-column-break" />}
              <section className="shopping-aisle" aria-labelledby={`review-${key}`}>
                <div className="shopping-aisle-heading">
                  <h2 id={`review-${key}`}>{title}</h2>
                  <span>{here.length}</span>
                </div>
                <ul className="shopping-items">
                  {here.flatMap((product) => product.batches.map((batch) => (
                    <ReviewRow key={batch.id} product={product} batch={batch} field={fields.get(batch.id)!} today={today}
                      hydrated={hydrated} conflict={conflicts.get(batch.id)} onChange={(value) => edit(batch, value)}
                      onResolve={(conflict, keep) => resolve(conflict, keep)} />
                  )))}
                </ul>
              </section>
            </Fragment>
          ))}
        </div>
      </div>

      <div className="pantry-review-aside">
        <div className="panel pantry-review-add">
          <label htmlFor="pantry-review-additions">Dopisz brakujące</label>
          <textarea id="pantry-review-additions" name="additions" rows={3} maxLength={4000} autoComplete="off"
            placeholder={"np. jajka 10\nryż 2 opak. po 500 g"} aria-describedby="pantry-review-additions-hint" value={additions}
            onChange={(event) => setAdditions(event.target.value)} />
          <p id="pantry-review-additions-hint" className="shopping-quick-add-hint">Każda linia to osobny produkt, np. „jajka 10”.</p>
        </div>

        <div className="pantry-review-bar">
          <div className="pantry-review-bar-text">
            {hydrated && (
              <p className="pantry-review-count" data-dirty={dirty || undefined}>
                Zmienione: <strong>{changed}</strong>{toAdd > 0 && <>, do dopisania: <strong>{toAdd}</strong></>}
              </p>
            )}
            <FormMessage state={pending ? {} : state} />
          </div>
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz przegląd"}</button>
        </div>
      </div>
    </form>
  );
}

function ReviewRow({ product, batch, field, today, hydrated, conflict, onChange, onResolve }: {
  product: Product;
  batch: PantryBatchData;
  field: Field;
  today: string;
  hydrated: boolean;
  conflict: Conflict | undefined;
  onChange: (value: string) => void;
  onResolve: (conflict: Conflict, keep: "theirs" | "mine") => void;
}) {
  const several = product.batches.length > 1;
  const status = batch.quantity > 0 ? expiryStatus(batch.expiresOn, today) : "none";
  const known = packageOf(batch);
  const size = known && packageText(known);
  const hint = [
    expiryHint(batch.expiresOn, status, today) ?? (several ? "bez terminu" : null),
    batch.location !== product.location ? pantryLocationLabels[batch.location] : null,
  ].filter(Boolean).join(" · ");
  const label = several ? [product.name, size, hint].filter(Boolean).join(", ") : product.name;
  const unit = product.unit ? unitAbbreviations[product.unit] : null;
  const changed = isChanged(field);
  const inputId = `q-${batch.id}`;

  return (
    <li className="pantry-review-row" data-changed={changed || undefined} data-conflict={conflict ? true : undefined}>
      <input type="hidden" name={`orig_${batch.id}`} value={field.orig} />
      <input type="hidden" name={`rev_${batch.id}`} value={field.rev} />
      <label className="pantry-review-text" htmlFor={inputId}>
        <span className="shopping-row-name">{product.name}</span>
        <span className="pantry-review-meta">
          {size && <span className="pantry-hint">{size}</span>}
          {hint && <span className="pantry-hint" data-tone={batch.quantity > 0 ? expiryTone(status) : undefined}>{hint}</span>}
          {changed && <span className="pantry-review-mark">zmienione</span>}
        </span>
      </label>
      <span className="pantry-review-amount">
        <input id={inputId} name={`q_${batch.id}`} inputMode="decimal" maxLength={12} autoComplete="off"
          aria-label={`Ilość: ${label}`} value={field.value} onChange={(event) => onChange(event.target.value)} />
        {unit && <span aria-hidden="true">{unit}</span>}
      </span>
      <button type="button" className="quiet pantry-review-zero" aria-label={`Wyzeruj: ${label}`}
        disabled={!hydrated || amount(field.value) === 0} onClick={() => onChange("0")}>Wyzeruj</button>
      {conflict?.current && (
        <div className="pantry-review-conflict" role="group" aria-label={`Konflikt: ${label}`}>
          <p>
            Ktoś zmienił w międzyczasie: teraz <strong>{formatQuantity(conflict.current.quantity, product.unit)}</strong>,
            {" "}Ty chciałeś <strong>{formatQuantity(conflict.mine, product.unit)}</strong>.
          </p>
          {hydrated ? (
            <div className="pantry-review-conflict-actions">
              <button type="button" className="secondary" onClick={() => onResolve(conflict, "theirs")}>Zostaw ich wartość</button>
              <button type="button" className="quiet" onClick={() => onResolve(conflict, "mine")}>Zapisz moją</button>
            </div>
          ) : (
            <p className="pantry-review-conflict-hint">W polu jest teraz zapisana wartość. Wpisz swoją i zapisz ponownie.</p>
          )}
        </div>
      )}
    </li>
  );
}
