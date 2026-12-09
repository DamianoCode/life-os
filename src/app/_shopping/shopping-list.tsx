"use client";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useLayoutEffect, useOptimistic, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { ExpenseForm } from "@/app/budzet/expense-form";
import { clearFormDraft } from "@/app/budzet/form-draft";
import { CategoryChip } from "@/app/icons";
import type { SavingsGoal } from "@/modules/budget/savings";
import { clearCheckedItemsAction, setShoppingItemCheckedAction, type FormState } from "@/modules/kitchen/shopping-actions";
import { transferToPantryAction, type PantryTransferState } from "@/modules/pantry/actions";
import { aisleIds, aisleLabels } from "@/modules/kitchen/vocabulary";
import { plural } from "../_recipes/recipe-text";
import { PantryTransferSheet } from "./pantry-transfer-sheet";
import { shoppingCategory, shoppingReceipt } from "./receipt-suggestion";
import { ShoppingRow, type ShoppingRowData } from "./shopping-row";

type ExpenseContext = {
  householdId: string;
  month: string;
  today: string;
  requestKey: string;
  currentUserId: string;
  payers: { userId: string; name: string }[];
  goals: SavingsGoal[];
  availableMinor: bigint;
  /** "Ze zdjęcia" in the suggestion when the server has a receipt reader (`receiptFormOptions()`). */
  receipt: { pdf: boolean } | null;
};

const itemCount = (count: number) => `${count} ${plural(count, "pozycja", "pozycje", "pozycji")}`;

function Chevron() {
  return (
    <svg className="icon shopping-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
  );
}

/**
 * The household's shopping list: items to buy grouped by aisle in shop order, bought ones folded at the bottom.
 * Ticks show at once (optimistic) and move the item between the two parts. "Wyczyść kupione" removes the
 * bought items and then only suggests an expense; nothing is saved to the budget without the user.
 * Before that, "Przenieś do zapasów" can move chosen bought items into the pantry; nothing goes there on its own.
 */
export function ShoppingList({ householdId, items, recipesHref, transferKey, expense }: {
  householdId: string;
  items: readonly ShoppingRowData[];
  recipesHref: string;
  /** Idempotency key for the first pantry transfer of this page; each answer brings the next one. */
  transferKey: string;
  /** What the expense suggestion needs; `null` hides it (e.g. no access to the budget). */
  expense: ExpenseContext | null;
}) {
  const [shown, setChecked] = useOptimistic(items as ShoppingRowData[], (current, change: { id: string; checked: boolean }) =>
    current.map((item) => item.id === change.id
      ? { ...item, checked: change.checked, checkedAt: change.checked ? new Date().toISOString() : null }
      : item));
  const [openId, setOpenId] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState("");
  const [clearState, clearAction, clearing] = useActionState(clearCheckedItemsAction, {});
  const [dismissed, setDismissed] = useState<FormState | null>(null);
  const confirmRef = useRef<HTMLDetailsElement>(null);
  const [transferState, transferAction, transferring] = useActionState(transferToPantryAction, { requestKey: transferKey });
  const [seenTransfer, setSeenTransfer] = useState<PantryTransferState | null>(null);
  // The transfer notice stays until the bought items are cleared; then the expense suggestion takes over.
  const [clearSeen, setClearSeen] = useState(clearState);
  if (clearSeen !== clearState) {
    setClearSeen(clearState);
    if ((clearState.clearedCount ?? 0) > 0) setSeenTransfer(transferState);
  }

  const [draftUser, draftHousehold, draftMonth] = expense ? [expense.currentUserId, expense.householdId, expense.month] : [];
  const forgetExpenseDraft = useCallback(() => {
    if (draftUser && draftHousehold && draftMonth) clearFormDraft("shopping-expense", draftUser, draftHousehold, draftMonth);
  }, [draftUser, draftHousehold, draftMonth]);

  // The suggestion lives as long as this page: each "Wyczyść kupione" starts with a clean draft, without the
  // amount or receipt of an earlier trip. A layout effect runs before the form's own (passive) restore, even when
  // the suggestion hydrates together with the list (cleared before JavaScript loaded).
  useLayoutEffect(forgetExpenseDraft, [forgetExpenseDraft]);

  useEffect(() => {
    // A transfer done: close the sheet, the notice under the list says what happened. When nothing is left to
    // offer, the sheet is already gone; focus goes to the notice instead of falling back to the page.
    if (!transferState.notice) return;
    const sheet = document.querySelector<HTMLDetailsElement>("details[data-pantry-transfer]");
    if (sheet?.open) {
      sheet.open = false;
      sheet.querySelector("summary")?.focus({ preventScroll: true });
    } else if (!sheet) {
      document.getElementById("shopping-transfer-notice")?.focus({ preventScroll: true });
    }
  }, [transferState]);

  useEffect(() => {
    // "Wyczyść kupione" sits at the bottom of the list; the suggestion appears at the top, so bring it into view.
    if ((clearState.clearedCount ?? 0) > 0) document.getElementById("shopping-suggestion-heading")?.focus();
  }, [clearState]);

  async function toggle(item: ShoppingRowData) {
    setChecked({ id: item.id, checked: !item.checked });
    setToggleError("");
    const form = new FormData();
    form.set("id", item.id);
    form.set("checked", String(!item.checked));
    const result = await setShoppingItemCheckedAction({}, form);
    if (result.error) setToggleError(result.error);
  }

  const toBuy = shown.filter(({ checked }) => !checked);
  const bought = shown.filter(({ checked }) => checked).sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? ""));
  const aisles = aisleIds.map((aisle) => ({ aisle, items: toBuy.filter((item) => item.aisle === aisle) }))
    .filter(({ items: inAisle }) => inAisle.length > 0);
  const toTransfer = bought.filter(({ transferred }) => !transferred);
  const transferNotice = transferState.notice && transferState !== seenTransfer ? transferState.notice : null;
  // Shown on the board too: without JavaScript the page comes back with the sheet closed.
  const transferError = transferState.error && transferState !== seenTransfer ? transferState.error : null;
  const suggest = expense && (clearState.clearedCount ?? 0) > 0 && clearState !== dismissed;

  const row = (item: ShoppingRowData) => (
    <ShoppingRow key={item.id} item={item} open={openId === item.id} onToggle={toggle}
      onOpenChange={(open) => setOpenId(open ? item.id : null)} />
  );

  return (
    <>
      {suggest && (
        <section className="panel shopping-suggestion" aria-labelledby="shopping-suggestion-heading">
          <CategoryChip category="food" />
          <div>
            <h2 id="shopping-suggestion-heading" tabIndex={-1}>Zapisz wydatek za zakupy?</h2>
            <p>
              Kupione pozycje zniknęły z listy. Wpisz kwotę z paragonu, a wydatek trafi do budżetu jako Żywność.
              Bez zapisu budżet się nie zmieni.
            </p>
          </div>
          <div className="shopping-suggestion-actions">
            <ExpenseForm householdId={expense.householdId} month={expense.month} today={expense.today} requestKey={expense.requestKey}
              payers={expense.payers} currentUserId={expense.currentUserId} goals={expense.goals} availableMinor={expense.availableMinor}
              defaultCategory={shoppingCategory} defaultTitle="Zakupy spożywcze" draftScope="shopping"
              receipt={expense.receipt} adaptReceipt={shoppingReceipt} />
            <button type="button" className="quiet" onClick={() => {
              forgetExpenseDraft();
              setDismissed(clearState);
            }}>Nie teraz</button>
          </div>
        </section>
      )}
      {shown.length === 0 ? (
        !suggest && (
          <div className="panel recipe-empty shopping-empty">
            <h2>Lista jest pusta</h2>
            <p>Dopisz wyżej, czego brakuje, albo dodaj składniki z przepisu — trafią do właściwych działów.</p>
            <Link className="secondary recipe-empty-action" href={recipesHref}>Wybierz przepis</Link>
          </div>
        )
      ) : (
        <div className="panel shopping-board">
          {toggleError && <p role="alert" className="form-error shopping-board-error">{toggleError}</p>}
          {toBuy.length === 0 && <p className="shopping-done">Wszystko kupione. Nowe pozycje pojawią się tutaj.</p>}
          {aisles.map(({ aisle, items: inAisle }) => (
            <section key={aisle} className="shopping-aisle" aria-labelledby={`aisle-${aisle}`}>
              <div className="shopping-aisle-heading">
                <h2 id={`aisle-${aisle}`}>{aisleLabels[aisle]}</h2>
                <span>{inAisle.length}</span>
              </div>
              <ul className="shopping-items">{inAisle.map(row)}</ul>
            </section>
          ))}
          {bought.length > 0 && (
            <details className="shopping-bought">
              <summary>
                <h2>Kupione ({bought.length})</h2>
                <Chevron />
              </summary>
              <ul className="shopping-items">{bought.map(row)}</ul>
              <div className="shopping-bought-actions">
                {toTransfer.length > 0 && (
                  <PantryTransferSheet householdId={householdId} items={toTransfer} state={transferState} action={transferAction}
                    pending={transferring} fresh={transferState !== seenTransfer} onOpen={() => setSeenTransfer(transferState)} />
                )}
                <details ref={confirmRef} className="shopping-clear">
                  <summary className="secondary shopping-clear-start">Wyczyść kupione</summary>
                  <form action={clearAction} className="shopping-clear-confirm" aria-label="Potwierdź czyszczenie kupionych">
                    <input type="hidden" name="householdId" value={householdId} />
                    <p>Usunąć z listy wszystko, co kupione ({itemCount(bought.length)})? Domownicy też przestaną to widzieć.</p>
                    <div className="shopping-clear-actions">
                      <button className="danger" disabled={clearing}>{clearing ? "Czyszczenie…" : "Tak, wyczyść"}</button>
                      <button type="button" className="quiet" onClick={() => {
                        if (!confirmRef.current) return;
                        confirmRef.current.open = false;
                        confirmRef.current.querySelector("summary")?.focus();
                      }}>Anuluj</button>
                    </div>
                  </form>
                </details>
              </div>
            </details>
          )}
          {transferNotice && (
            <p id="shopping-transfer-notice" tabIndex={-1} role="status" className="form-notice shopping-transfer-notice">
              {transferNotice}{" "}
              <Link href={`/zapasy?dom=${encodeURIComponent(householdId)}`}>Zobacz zapasy</Link>
            </p>
          )}
          {transferError && <p role="alert" className="form-error shopping-transfer-notice">{transferError}</p>}
          {clearState.error && <FormMessage state={{ error: clearState.error }} />}
        </div>
      )}
    </>
  );
}
