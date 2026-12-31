"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { FormMessage } from "@/app/forms";
import { countedInPackages, packageOf, type PackageColumns, type PackageSize } from "@/modules/kitchen/amounts";
import { unitLabels } from "@/modules/kitchen/vocabulary";
import {
  addPantryToShoppingAction, deletePantryItemAction, updatePantryItemAction, type PantryFormState,
} from "@/modules/pantry/actions";
import { expiryStatus } from "@/modules/pantry/expiry";
import type { PantryProduct } from "@/modules/pantry/group";
import { pantryLocations, type PantryLocation } from "@/modules/pantry/vocabulary";
import { packageField, PackageFields } from "./package-fields";
import {
  amountText, batchCount, dayText, expiryHint, expiryPhrase, expiryTone, pantryLocationLabels, productAmount, productContents,
  productDomId, quantityField,
} from "./pantry-text";
import type { PantryRowData } from "./pantry-row-data";

export type PantryBatchData = Omit<PantryRowData, "createdAt"> & { createdAt: Date };
type Product = PantryProduct<PantryBatchData>;

function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
  );
}

const TrashPath = <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />;

/** "2 opak. po 500 g · do 12 grudnia · Lodówka": a batch in words. */
function batchText(batch: PackageColumns & { quantity: number; expiresOn: string | null; location: PantryLocation }, unit: Product["unit"], today: string) {
  return [
    amountText(batch.quantity, unit, batch),
    batch.expiresOn ? `do ${dayText(batch.expiresOn, today)}` : "bez terminu",
    pantryLocationLabels[batch.location],
  ].join(" · ");
}

/**
 * One product (name + unit) with its total. The row opens its batches; − and + sit at the thumb, 48px each.
 * The minus at zero is disabled; the product then moves to "Skończyło się" instead of disappearing.
 */
export function PantryProductRow({ product, today, open, lastPackage, onOpenChange, onAdjust }: {
  product: Product;
  today: string;
  open: boolean;
  /** The package size this product had last, in any unit it is counted in. */
  lastPackage?: PackageSize;
  onOpenChange: (open: boolean) => void;
  onAdjust: (product: Product, direction: "up" | "down") => void;
}) {
  const amount = productAmount(product);
  const contents = productContents(product);
  const hint = expiryHint(product.nearestExpiry, product.status, today);
  const rowId = productDomId(product.key);
  const panelId = `${rowId}-batches`;

  return (
    <li className="shopping-row pantry-product" id={rowId} data-open={open || undefined}>
      <button type="button" className="pantry-product-main" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={[product.name, amount, contents && `razem ${contents}`].filter(Boolean).join(", ")} aria-describedby={hint ? `${panelId}-hint` : undefined}
        onClick={() => onOpenChange(!open)}>
        <span className="pantry-product-text">
          <span className="shopping-row-name">{product.name}</span>
          {hint && <span id={`${panelId}-hint`} className="pantry-hint" data-tone={expiryTone(product.status)}>{hint}</span>}
        </span>
        <span className="pantry-product-amount">
          <span className="shopping-row-amount">{amount}</span>
          {contents && <span className="pantry-hint">razem {contents}</span>}
        </span>
      </button>
      <div className="pantry-stepper">
        <button type="button" className="pantry-step" aria-label={`Zmniejsz: ${product.name}`} disabled={product.total <= 0}
          onClick={() => onAdjust(product, "down")}><Icon size={22}><path d="M5 12h14" /></Icon></button>
        <button type="button" className="pantry-step" aria-label={`Zwiększ: ${product.name}`}
          onClick={() => onAdjust(product, "up")}><Icon size={22}><path d="M12 5v14M5 12h14" /></Icon></button>
      </div>
      {open && (
        <div id={panelId} className="pantry-batches">
          {product.batches.length > 1 && (
            <p className="pantry-batches-count">{batchCount(product.batches.length)}, najpierw te z najbliższym terminem</p>
          )}
          <ul className="pantry-batch-list" aria-label={`Partie: ${product.name}`}>
            {product.batches.map((batch) => <PantryBatchRow key={batch.id} batch={batch} product={product} today={today} lastPackage={lastPackage} />)}
          </ul>
        </div>
      )}
    </li>
  );
}

function PantryBatchRow({ batch, product, today, lastPackage }: { batch: PantryBatchData; product: Product; today: string; lastPackage?: PackageSize }) {
  const [editing, setEditing] = useState(false);
  const status = batch.quantity > 0 ? expiryStatus(batch.expiresOn, today) : "none";
  const text = batchText(batch, product.unit, today);
  const editorId = `pantry-batch-${batch.id}`;

  return (
    <li className="pantry-batch" data-editing={editing || undefined}>
      <div className="pantry-batch-summary">
        <span className="pantry-batch-text">
          <span className="pantry-batch-amount">{amountText(batch.quantity, product.unit, batch)}</span>
          <span className="pantry-batch-meta">
            {batch.expiresOn ? `do ${dayText(batch.expiresOn, today)}` : "bez terminu"}
            {expiryTone(status) && batch.expiresOn && (
              <>, <span className="pantry-hint" data-tone={expiryTone(status)}>{expiryPhrase(batch.expiresOn, today)}</span></>
            )}
            {" · "}{pantryLocationLabels[batch.location]}
          </span>
        </span>
        <button type="button" className="shopping-row-edit" aria-expanded={editing} aria-controls={editing ? editorId : undefined}
          aria-label={`Edytuj partię: ${product.name}, ${text}`} onClick={() => setEditing(!editing)}>
          <Icon>{editing ? <path d="m6 15 6-6 6 6" /> : <path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" />}</Icon>
        </button>
      </div>
      {editing && <PantryBatchEditor id={editorId} batch={batch} product={product} today={today} lastPackage={lastPackage} onDone={() => setEditing(false)} />}
    </li>
  );
}

/**
 * Quantity, package size, place and date of one batch. Fields are controlled, so a conflict keeps what the user typed: the message
 * shows what is stored now, and the next save goes against that version.
 */
function PantryBatchEditor({ id, batch, product, today, lastPackage, onDone }: {
  id: string;
  batch: PantryBatchData;
  product: Product;
  today: string;
  lastPackage?: PackageSize;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(updatePantryItemAction, {});
  const [deleteState, deleteAction, deleting] = useActionState(deletePantryItemAction, {});
  const [quantity, setQuantity] = useState(quantityField(batch.quantity));
  const [size, setSize] = useState(packageField(packageOf(batch)));
  const [location, setLocation] = useState<PantryLocation>(batch.location);
  const [expiresOn, setExpiresOn] = useState(batch.expiresOn ?? "");
  const [revision, setRevision] = useState(batch.revision);
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLDetailsElement>(null);
  const conflict = state.conflict;

  useEffect(() => {
    if (state.notice && !state.error) onDone();
  }, [state, onDone]);

  useEffect(() => {
    if (conflict) setRevision(conflict.revision);
  }, [conflict]);

  const unit = product.unit ? unitLabels[product.unit] : null;

  return (
    <div id={id} className="shopping-row-panel pantry-batch-panel" data-pause-refresh>
      <form action={action} className="field-stack shopping-edit-form pantry-edit-form"
        aria-label={`Edytuj partię: ${product.name}`}>
        <input type="hidden" name="id" value={batch.id} />
        <input type="hidden" name="expectedRevision" value={revision} />
        <label>Ilość{unit && <span className="optional"> ({unit})</span>}
          <input name="quantity" inputMode="decimal" maxLength={12} autoComplete="off" required value={quantity}
            onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <label>Miejsce
          <select name="location" value={location} onChange={(event) => setLocation(event.target.value as PantryLocation)}>
            {pantryLocations.map((place) => <option key={place} value={place}>{pantryLocationLabels[place]}</option>)}
          </select>
        </label>
        {countedInPackages(product.unit) && (
          <PackageFields names={{ quantity: "packageQuantity", unit: "packageUnit" }} value={size} onChange={setSize} suggestion={lastPackage} />
        )}
        <label className="pantry-edit-date">Termin <span className="optional">(puste = bez terminu)</span>
          <input type="date" name="expiresOn" value={expiresOn} min="2000-01-01" max="2100-12-31"
            onChange={(event) => setExpiresOn(event.target.value)} />
        </label>
        {conflict ? (
          <div role="alert" className="pantry-conflict">
            <p>{state.error ?? "Ktoś w międzyczasie zmienił tę partię."}</p>
            <p>Teraz zapisane: <strong>{batchText(conflict, product.unit, today)}</strong>.
              {" "}Zapisz jeszcze raz, żeby nadpisać, albo wczytaj zapisane wartości.</p>
            <button type="button" className="quiet" onClick={() => {
              setQuantity(quantityField(conflict.quantity));
              setSize(packageField(packageOf(conflict)));
              setLocation(conflict.location);
              setExpiresOn(conflict.expiresOn ?? "");
            }}>Wczytaj zapisane wartości</button>
          </div>
        ) : <FormMessage state={state.error ? { error: state.error } : {}} />}
        <div className="shopping-edit-actions">
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz"}</button>
          <button type="button" className="quiet" onClick={onDone}>Anuluj</button>
        </div>
      </form>
      <details ref={confirmRef} className="shopping-clear pantry-delete" onToggle={(event) => setConfirming(event.currentTarget.open)}>
        <summary className="quiet shopping-delete-button"><Icon size={18}>{TrashPath}</Icon>Usuń partię</summary>
        <form action={deleteAction} className="shopping-clear-confirm" aria-label={`Potwierdź usunięcie partii: ${product.name}`}
          data-pause-refresh={confirming || undefined}>
          <input type="hidden" name="id" value={batch.id} />
          <p>Usunąć tę partię ({batchText(batch, product.unit, today)})? Domownicy też przestaną ją widzieć.</p>
          <div className="shopping-clear-actions">
            <button className="danger" disabled={deleting}>{deleting ? "Usuwanie…" : "Tak, usuń"}</button>
            <button type="button" className="quiet" onClick={() => {
              if (!confirmRef.current) return;
              confirmRef.current.open = false;
              confirmRef.current.querySelector("summary")?.focus();
            }}>Anuluj</button>
          </div>
          <FormMessage state={deleteState.error ? { error: deleteState.error } : {}} />
        </form>
      </details>
    </div>
  );
}

/** A used-up product in "Skończyło się": put it on the shopping list, or remove it for good (every row of it). */
export function PantryEmptyRow({ product, householdId, shoppingHref }: {
  product: Product;
  householdId: string;
  shoppingHref: string;
}) {
  const [addState, addAction, adding] = useActionState(addPantryToShoppingAction, {});
  const [deleteState, deleteAll, deleting] = useActionState(async (_previous: PantryFormState): Promise<PantryFormState> => {
    for (const batch of product.batches) {
      const form = new FormData();
      form.set("id", batch.id);
      const result = await deletePantryItemAction({}, form);
      if (result.error) return result;
    }
    return {};
  }, {});
  const [confirming, setConfirming] = useState(false);
  const startRef = useRef<HTMLButtonElement>(null);
  const unit = product.unit ? unitLabels[product.unit] : null;

  return (
    <li id={productDomId(product.key)} className="pantry-empty-row">
      <div className="pantry-empty-main">
        <span className="shopping-row-name">{product.name}{unit && <span className="pantry-empty-unit"> · {unit}</span>}</span>
        <div className="pantry-empty-actions">
          <form action={addAction}>
            <input type="hidden" name="householdId" value={householdId} />
            <input type="hidden" name="name" value={product.name} />
            <input type="hidden" name="unit" value={product.unit ?? ""} />
            <button className="secondary pantry-to-shopping" disabled={adding} aria-label={`Dodaj do listy zakupów: ${product.name}`}>
              <Icon size={18}><path d="M4.5 9h15l-1.3 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3zM8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M12 12v5M9.5 14.5h5" /></Icon>
              {adding ? "Dodawanie…" : "Dodaj do listy zakupów"}
            </button>
          </form>
          {!confirming && (
            <button ref={startRef} type="button" className="quiet shopping-delete-button" aria-label={`Usuń: ${product.name}`}
              onClick={() => setConfirming(true)}><Icon size={18}>{TrashPath}</Icon>Usuń</button>
          )}
        </div>
      </div>
      {confirming && (
        <form action={deleteAll} className="shopping-clear-confirm" aria-label={`Potwierdź usunięcie: ${product.name}`} data-pause-refresh>
          <p>Usunąć „{product.name}” z zapasów? Zniknie też z „Skończyło się” u domowników.</p>
          <div className="shopping-clear-actions">
            <button className="danger" disabled={deleting}>{deleting ? "Usuwanie…" : "Tak, usuń"}</button>
            <button type="button" className="quiet" onClick={() => {
              setConfirming(false);
              requestAnimationFrame(() => startRef.current?.focus());
            }}>Anuluj</button>
          </div>
        </form>
      )}
      {addState.notice && (
        <p role="status" className="form-notice pantry-to-shopping-notice">
          {addState.notice} <Link href={shoppingHref}>Przejdź do listy</Link>
        </p>
      )}
      <FormMessage state={addState.error ? { error: addState.error } : deleteState.error ? { error: deleteState.error } : {}} />
    </li>
  );
}
