"use client";

import Link from "next/link";
import { Fragment, startTransition, useMemo, useOptimistic, useState } from "react";
import type { PackageSize } from "@/modules/kitchen/amounts";
import { matchKey } from "@/modules/kitchen/match-key";
import { itemKey } from "@/modules/kitchen/merge";
import { adjustPantryAction } from "@/modules/pantry/actions";
import { planConsumption, planIncrease, stepFor } from "@/modules/pantry/consumption";
import { groupPantry, type PantryProduct } from "@/modules/pantry/group";
import { lastPackages } from "@/modules/pantry/package";
import { pantryLocations } from "@/modules/pantry/vocabulary";
import { secondColumnStart } from "../_shopping/two-columns";
import { ModuleIcon } from "../icons";
import { PantryEmptyRow, PantryProductRow, type PantryBatchData } from "./pantry-product";
import { expiringAmount, expiringProducts, expiryPhrase, expiryTone, pantryLocationLabels, productCount, productDomId } from "./pantry-text";
import type { PantryRowData } from "./pantry-row-data";

/** How many expiring products a phone shows at first, so the pantry itself starts on the first screen. */
const expiringAtFirst = 3;

type Adjustment = { key: string; direction: "up" | "down" };

/** What the server will do for one tap of − or +, applied to the rows on screen so the change shows at once. */
function adjustRows(rows: PantryBatchData[], { key, direction }: Adjustment): PantryBatchData[] {
  const batches = rows.filter((row) => itemKey(row.name, row.unit) === key);
  if (batches.length === 0) return rows;
  const step = stepFor(batches[0].unit);
  if (direction === "down") {
    if (batches.every((batch) => batch.quantity <= 0)) return rows;
    const plan = planConsumption(batches, step);
    const updates = new Map(plan.updates.map(({ id, quantity }) => [id, quantity]));
    const deletes = new Set(plan.deletes);
    return rows.filter((row) => !deletes.has(row.id)).map((row) => {
      const quantity = updates.get(row.id);
      if (quantity === undefined) return row;
      return { ...row, quantity, expiresOn: quantity === 0 ? null : row.expiresOn };
    });
  }
  const target = planIncrease(batches, step);
  if (!target) return rows;
  return rows.map((row) => row.id !== target.id ? row
    : { ...row, quantity: target.quantity, expiresOn: row.quantity === 0 ? null : row.expiresOn });
}

/** "Co ugotować z tego, co mam", narrowed to recipes that use this product. */
const recipesWithHref = (householdId: string, name: string) =>
  `/przepisy?${new URLSearchParams({ dom: householdId, widok: "z-zapasow", produkt: name })}`;

function Chevron() {
  return (
    <svg className="icon shopping-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
  );
}

/**
 * The household's pantry: what expires soon on top, then products by place, used-up products folded at the bottom.
 * On a wide screen the places stand in two columns, with what expires beside them.
 * − and + change the stock at once (optimistic) and take from the batch that expires first.
 */
export function PantryBoard({ householdId, today, rows, shoppingHref }: {
  householdId: string;
  /** Warsaw calendar day of the request. */
  today: string;
  rows: readonly PantryRowData[];
  shoppingHref: string;
}) {
  const batches = useMemo(() => rows.map((row) => ({ ...row, createdAt: new Date(row.createdAt) })), [rows]);
  const packages = useMemo<ReadonlyMap<string, PackageSize>>(
    () => lastPackages(rows.map((row) => ({ ...row, updatedAt: new Date(row.updatedAt) }))), [rows]);
  const [shown, adjustShown] = useOptimistic(batches, adjustRows);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [adjustError, setAdjustError] = useState("");
  const [allExpiring, setAllExpiring] = useState(false);

  const products = groupPantry(shown, today);
  const inStock = products.filter(({ total }) => total > 0);
  const usedUp = products.filter(({ total }) => total <= 0);
  const expiring = expiringProducts(inStock);
  const places = pantryLocations.map((location) => ({ location, products: inStock.filter((product) => product.location === location) }));
  // Divided again only when a product comes or goes. − and + may empty a place or bring forward a batch kept elsewhere, and
  // neither may move the other places to the other column under the cursor.
  const productKeys = products.map(({ key }) => key).sort().join("\n");
  const divide = () => ({ productKeys, secondColumn: secondColumnStart(pantryLocations.map((location) => products.filter((product) => product.location === location).length)) });
  const [division, setDivision] = useState(divide);
  if (division.productKeys !== productKeys) setDivision(divide());
  const { secondColumn } = division;

  function adjust(product: PantryProduct<PantryBatchData>, direction: "up" | "down") {
    setAdjustError("");
    startTransition(async () => {
      adjustShown({ key: product.key, direction });
      const form = new FormData();
      form.set("householdId", householdId);
      form.set("name", product.name);
      form.set("unit", product.unit ?? "");
      form.set("direction", direction);
      const result = await adjustPantryAction({}, form);
      if (result.error) setAdjustError(result.error);
    });
  }

  function show(key: string) {
    setOpenKey(key);
    requestAnimationFrame(() => {
      const row = document.getElementById(productDomId(key));
      row?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      row?.querySelector<HTMLButtonElement>(".pantry-product-main")?.focus({ preventScroll: true });
    });
  }

  if (products.length === 0) {
    return (
      <div className="panel recipe-empty shopping-empty pantry-empty">
        <h2>Zapasy są puste</h2>
        <p>Dodaj pierwsze produkty, np. „jajka 10”. Z datą ważności podpowiemy, co zjeść najpierw.</p>
      </div>
    );
  }

  return (
    <>
      {expiring.length === 0 ? (
        <p className="panel shopping-aside shopping-aside-top shopping-aside-hint">Żaden termin nie kończy się w ciągu 7 dni.</p>
      ) : (
        <section className="panel shopping-aside shopping-aside-top pantry-expiring" data-all={allExpiring || undefined} aria-labelledby="pantry-expiring-heading">
          <div className="pantry-expiring-heading">
            <h2 id="pantry-expiring-heading">Termin się kończy</h2>
            <span>{productCount(expiring.length)}</span>
            {expiring.length > expiringAtFirst && (
              <button type="button" className="quiet pantry-expiring-all" aria-expanded={allExpiring} aria-controls="pantry-expiring-list"
                onClick={() => setAllExpiring(!allExpiring)}>
                {allExpiring ? "Pokaż mniej" : `Pokaż wszystkie (${expiring.length})`}
              </button>
            )}
          </div>
          <ul id="pantry-expiring-list" className="pantry-expiring-list">
            {expiring.map((product, index) => (
              <li key={product.key} data-later={index >= expiringAtFirst || undefined} data-tone={expiryTone(product.status)}>
                <button type="button" className="pantry-expiring-item" onClick={() => show(product.key)}
                  aria-label={`${product.name}, ${expiringAmount(product)}, ${expiryPhrase(product.nearestExpiry!, today)}`}>
                  <span className="pantry-expiring-mark" aria-hidden="true" />
                  <span className="pantry-expiring-name">{product.name}</span>
                  <span className="pantry-expiring-amount">{expiringAmount(product)}</span>
                  <span className="pantry-expiring-when">{expiryPhrase(product.nearestExpiry!, today)}</span>
                </button>
                <Link className="pantry-expiring-recipes" href={recipesWithHref(householdId, product.name)}
                  aria-label={`Przepisy z tym produktem: ${product.name}`}>
                  <ModuleIcon module="przepisy" size={22} /><span>Przepisy z tym produktem</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="panel shopping-board pantry-board">
        {adjustError && <p role="alert" className="form-error shopping-board-error">{adjustError}</p>}
        {inStock.length === 0 && <p className="shopping-done">Wszystko się skończyło. Dopisz wyżej, co jest w domu.</p>}
        <div className="shopping-aisles" data-columns={secondColumn === null ? undefined : 2}>
          {places.map(({ location, products: here }, index) => (
            <Fragment key={location}>
              {index === secondColumn && <div className="shopping-column-break" />}
              {here.length > 0 && (
                <section className="shopping-aisle" aria-labelledby={`place-${location}`}>
                  <div className="shopping-aisle-heading">
                    <h2 id={`place-${location}`}>{pantryLocationLabels[location]}</h2>
                    <span>{here.length}</span>
                  </div>
                  <ul className="shopping-items">
                    {here.map((product) => (
                      <PantryProductRow key={product.key} product={product} today={today} open={openKey === product.key}
                        lastPackage={packages.get(matchKey(product.name))}
                        onOpenChange={(open) => setOpenKey(open ? product.key : null)} onAdjust={adjust} />
                    ))}
                  </ul>
                </section>
              )}
            </Fragment>
          ))}
        </div>
        {usedUp.length > 0 && (
          <details className="shopping-bought pantry-used-up">
            <summary>
              <h2>Skończyło się ({usedUp.length})</h2>
              <Chevron />
            </summary>
            <ul className="shopping-items">
              {usedUp.map((product) => (
                <PantryEmptyRow key={product.key} product={product} householdId={householdId} shoppingHref={shoppingHref} />
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}
