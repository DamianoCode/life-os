"use client";

import Link from "next/link";
import { useActionState, useEffect, useOptimistic, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { clearCheckedItemsAction, setShoppingItemCheckedAction } from "@/modules/kitchen/shopping-actions";
import type { ExpenseState } from "@/modules/budget/expense-input";
import { clearUnsettledNote, shownBoughtValue, unsettledItems } from "@/modules/kitchen/settlement";
import { settleShoppingExpenseAction } from "@/modules/kitchen/settlement-action";
import { transferToPantryAction, type PantryTransferState } from "@/modules/pantry/actions";
import { aisleIds, aisleLabels } from "@/modules/kitchen/vocabulary";
import { plural } from "../_recipes/recipe-text";
import { PantryTransferSheet } from "./pantry-transfer-sheet";
import { SettleBar, settleBarId, type ExpenseContext } from "./settle-bar";
import { ShoppingRow, type ShoppingRowData } from "./shopping-row";

/** What the list says about the last "Zapisz wydatek" answer while the sheet is closed (e.g. without JavaScript). */
function settleMessage(state: ExpenseState): { error?: string; notice?: string } | null {
  if (state.error) return { error: `Wydatku nie zapisano. ${state.error}` };
  if (state.fieldErrors) return { error: "Wydatku nie zapisano. Otwórz „Zapisz wydatek” i sprawdź pola." };
  if (state.conflict) return { error: "Ten wpis został już zapisany z innymi danymi. Sprawdź historię wydatków przed dodaniem kolejnego." };
  if (state.notice) return { notice: state.notice };
  return null;
}

const itemCount = (count: number) => `${count} ${plural(count, "pozycja", "pozycje", "pozycji")}`;

function Chevron() {
  return (
    <svg className="icon shopping-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
  );
}

/**
 * The household's shopping list: items to buy grouped by aisle in shop order, bought ones folded at the bottom.
 * Ticks show at once (optimistic) and move the item between the two parts.
 * - Bought items without an expense keep a bar above the list; its sheet saves one expense for the ticked ones
 *   and marks them settled (`SettleBar`). Nothing is saved to the budget without the user. With a receipt reader the
 *   bar also offers "Mam paragon", which matches a receipt to the list before anything is ticked off.
 * - "Przenieś do zapasów" moves chosen bought items into the pantry, independently of the expense.
 * - "Wyczyść kupione" only removes the bought items; it says when some of them have no expense yet.
 */
export function ShoppingList({ householdId, items, recipesHref, transferKey, expense }: {
  householdId: string;
  items: readonly ShoppingRowData[];
  recipesHref: string;
  /** Idempotency key for the first pantry transfer of this page; each answer brings the next one. */
  transferKey: string;
  /** What the expense sheet needs; `null` hides the bar (e.g. no access to the budget). */
  expense: ExpenseContext | null;
}) {
  const [shown, setChecked] = useOptimistic(items as ShoppingRowData[], (current, change: { id: string; checked: boolean }) =>
    current.map((item) => item.id !== change.id ? item : change.checked
      ? { ...item, checked: true, checkedAt: item.checkedAt ?? new Date().toISOString() }
      // Un-ticked: to buy again, so neither in the pantry nor settled (as the server does it).
      : { ...item, checked: false, checkedAt: null, transferred: false, settled: false, expense: null }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState("");
  const [toggleNotice, setToggleNotice] = useState("");
  // Owned here, not by the sheet: the answer is shown above the list too, where it survives the sheet being closed
  // (a page without JavaScript comes back with it closed) or gone (the last item was removed meanwhile).
  const settleActionState = useActionState(settleShoppingExpenseAction, { requestKey: expense?.requestKey ?? "" });
  const [settleState] = settleActionState;
  const [settleSeen, setSettleSeen] = useState<ExpenseState | null>(null);
  const [clearState, clearAction, clearing] = useActionState(clearCheckedItemsAction, {});
  const [clearNoticeSeen, setClearNoticeSeen] = useState(clearState);
  const confirmRef = useRef<HTMLDetailsElement>(null);
  const [transferState, transferAction, transferring] = useActionState(transferToPantryAction, { requestKey: transferKey });
  const [seenTransfer, setSeenTransfer] = useState<PantryTransferState | null>(null);
  // The sheet stays while it is open, also when its save settled the last items, so its notice stays in view.
  const [settleOpen, setSettleOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  // The transfer notice stays until the bought items are cleared.
  const [clearSeen, setClearSeen] = useState(clearState);
  if (clearSeen !== clearState) {
    setClearSeen(clearState);
    if ((clearState.clearedCount ?? 0) > 0) setSeenTransfer(transferState);
  }

  useEffect(() => setHydrated(true), []);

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
    // The bought section (and with it the button) is gone after clearing: focus goes to the notice.
    if (clearState.notice) document.getElementById("shopping-clear-notice")?.focus({ preventScroll: true });
  }, [clearState]);

  const toBuy = shown.filter(({ checked }) => !checked);
  const bought = shown.filter(({ checked }) => checked).sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? ""));
  const unsettled = unsettledItems(bought);
  // With a receipt reader the bar also stays for "Mam paragon" while something is to buy.
  const showBar = expense !== null && (unsettled.length > 0 || settleOpen || (expense.receipt !== null && toBuy.length > 0));

  const barShown = useRef(showBar);
  useEffect(() => {
    // Closing the sheet after its save settled the last items removes the bar with the button that opened it.
    if (barShown.current && !showBar && document.activeElement === document.body) {
      document.querySelector<HTMLElement>(".shopping-bought summary")?.focus({ preventScroll: true });
    }
    barShown.current = showBar;
  }, [showBar]);

  async function toggle(item: ShoppingRowData) {
    setChecked({ id: item.id, checked: !item.checked });
    setToggleError("");
    // Un-ticking clears the item's settlement; its expense stays in the budget, which is worth saying.
    setToggleNotice(item.checked && item.settled && item.expense
      ? `Wydatek „${item.expense.title}” zostaje w budżecie. Pozycja wróci do rozliczenia.` : "");
    setClearNoticeSeen(clearState);
    const form = new FormData();
    form.set("id", item.id);
    form.set("checked", String(!item.checked));
    const result = await setShoppingItemCheckedAction({}, form);
    if (result.error) setToggleError(result.error);
  }

  function closeConfirm() {
    if (!confirmRef.current) return;
    confirmRef.current.open = false;
    confirmRef.current.querySelector("summary")?.focus();
  }

  function openSettleSheet() {
    if (confirmRef.current) confirmRef.current.open = false;
    const opener = document.querySelector<HTMLElement>(`#${settleBarId} summary`);
    // Focused first: closing the sheet returns focus to its opener.
    opener?.focus({ preventScroll: true });
    opener?.click();
  }

  const aisles = aisleIds.map((aisle) => ({ aisle, items: toBuy.filter((item) => item.aisle === aisle) }))
    .filter(({ items: inAisle }) => inAisle.length > 0);
  const toTransfer = bought.filter(({ transferred }) => !transferred);
  const transferNotice = transferState.notice && transferState !== seenTransfer ? transferState.notice : null;
  // Shown on the board too: without JavaScript the page comes back with the sheet closed.
  const transferError = transferState.error && transferState !== seenTransfer ? transferState.error : null;
  const clearNotice = clearState.notice && clearState !== clearNoticeSeen ? clearState.notice : null;
  const unsettledNote = expense ? clearUnsettledNote(bought.length, unsettled.length) : null;
  const settleAnswer = !settleOpen && settleState !== settleSeen ? settleMessage(settleState) : null;

  const row = (item: ShoppingRowData) => (
    <ShoppingRow key={item.id} item={item} open={openId === item.id} onToggle={toggle}
      onOpenChange={(open) => setOpenId(open ? item.id : null)} />
  );

  return (
    <>
      {showBar && (
        <SettleBar items={unsettled} toBuy={toBuy} knownIds={new Set(shown.map(({ id }) => id))} expense={expense}
          actionState={settleActionState} onOpenChange={(open) => {
          if (open) setSettleSeen(settleState);
          setSettleOpen(open);
        }} />
      )}
      {settleAnswer && (
        <p role={settleAnswer.error ? "alert" : "status"} className={settleAnswer.error ? "form-error shopping-settle-answer" : "form-notice shopping-settle-answer"}>
          {settleAnswer.error ?? settleAnswer.notice}
        </p>
      )}
      {clearNotice && (
        <p id="shopping-clear-notice" tabIndex={-1} role="status" className="form-notice shopping-clear-notice">{clearNotice}</p>
      )}
      {shown.length === 0 ? (
        <div className="panel recipe-empty shopping-empty">
          <h2>Lista jest pusta</h2>
          <p>Dopisz wyżej, czego brakuje, albo dodaj składniki z przepisu — trafią do właściwych działów.</p>
          <Link className="secondary recipe-empty-action" href={recipesHref}>Wybierz przepis</Link>
        </div>
      ) : (
        <div className="panel shopping-board">
          {toggleError && <p role="alert" className="form-error shopping-board-error">{toggleError}</p>}
          {toggleNotice && <p role="status" className="form-notice shopping-board-error">{toggleNotice}</p>}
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
                {/* Open again when the bought items changed under the confirmation, also without JavaScript. */}
                <details ref={confirmRef} className="shopping-clear" open={Boolean(clearState.stale)}>
                  <summary className="secondary shopping-clear-start">Wyczyść kupione</summary>
                  <form action={clearAction} className="shopping-clear-confirm" aria-label="Potwierdź czyszczenie kupionych">
                    <input type="hidden" name="householdId" value={householdId} />
                    {/* What this confirmation shows: the server removes nothing when the bought items changed meanwhile. */}
                    {bought.map((item) => <input key={item.id} type="hidden" name="shown" value={shownBoughtValue(item)} />)}
                    {clearState.stale && clearState.error && <p role="alert" className="form-error">{clearState.error}</p>}
                    <p>
                      Usunąć z listy wszystko, co kupione ({itemCount(bought.length)})? Domownicy też przestaną to widzieć.
                      {unsettledNote && <> <strong>{unsettledNote}</strong> Wyczyszczenie nie zapisze wydatku.</>}
                    </p>
                    <div className="shopping-clear-actions">
                      <button className="danger" disabled={clearing}>{clearing ? "Czyszczenie…" : "Tak, wyczyść"}</button>
                      {unsettledNote && hydrated && (
                        <button type="button" className="secondary" onClick={openSettleSheet}>Najpierw zapisz wydatek</button>
                      )}
                      <button type="button" className="quiet" onClick={closeConfirm}>Anuluj</button>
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
          {clearState.error && !clearState.stale && <FormMessage state={{ error: clearState.error }} />}
        </div>
      )}
    </>
  );
}
