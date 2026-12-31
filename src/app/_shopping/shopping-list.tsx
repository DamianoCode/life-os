"use client";

import Link from "next/link";
import { Fragment, useActionState, useEffect, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { clearCheckedItemsAction, setShoppingItemCheckedAction } from "@/modules/kitchen/shopping-actions";
import type { ExpenseState } from "@/modules/budget/expense-input";
import { clearUnsettledNote, shownBoughtValue, unsettledItems } from "@/modules/kitchen/settlement";
import type { PackageSize } from "@/modules/kitchen/amounts";
import type { ListPrices } from "@/modules/kitchen/prices/service";
import { settleShoppingExpenseAction } from "@/modules/kitchen/settlement-action";
import { transferToPantryAction, type PantryTransferState } from "@/modules/pantry/actions";
import { aisleIds, aisleLabels } from "@/modules/kitchen/vocabulary";
import { reloadPage, returnToServer } from "../_offline/return-to-server";
import { useSavedList } from "../_offline/use-saved-list";
import { AutoRefresh, busy } from "./auto-refresh";
import { PantryTransferSheet } from "./pantry-transfer-sheet";
import { QuickAdd } from "./quick-add";
import { SettleBar, settleBarId, type ExpenseContext } from "./settle-bar";
import { hasEstimate, itemCount, ListEstimate } from "./list-estimate";
import { ShoppingRow, type ShoppingRowData, type ShownRow } from "./shopping-row";
import { waitingReason } from "./sync-text";
import { SyncTray } from "./sync-tray";
import { secondColumnStart } from "./two-columns";
import { connectionError, useOnlineAction } from "./use-online-action";
import { useShoppingSync } from "./use-shopping-sync";

/** What the list says about the last "Zapisz wydatek" answer while the sheet is closed (e.g. without JavaScript). */
function settleMessage(state: ExpenseState): { error?: string; notice?: string } | null {
  if (state.error) return { error: `Wydatku nie zapisano. ${state.error}` };
  if (state.fieldErrors) return { error: "Wydatku nie zapisano. Otwórz „Zapisz wydatek” i sprawdź pola." };
  if (state.conflict) return { error: "Ten wpis został już zapisany z innymi danymi. Sprawdź historię wydatków przed dodaniem kolejnego." };
  if (state.notice) return { notice: state.notice };
  return null;
}

/** A form without JavaScript aside, nothing here is lost by a reload except text being written. */
function leaveSavedPage() {
  if (!busy(true)) returnToServer();
}

function Chevron() {
  return (
    <svg className="icon shopping-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
  );
}

/**
 * The household's shopping list: items to buy grouped by aisle in shop order, bought ones folded at the bottom.
 * On a wide screen the aisles stand in two columns, with the expense bar, the sum and the bought items beside them.
 * New items and ticks show at once; a tick moves the item between the two parts. They wait on this device until the server
 *   has them (`useShoppingSync`), so they survive a lost connection, a refresh and a closed tab.
 * - The list itself stays on the device too (`useSavedList`); without a connection it opens from there
 *   (`openedOffline`, `src/app/bez-sieci/`).
 * - Whatever needs the server's own list (expense, receipt, pantry, clearing) waits until those changes are sent
 *   (`waitingReason`).
 * - Bought items without an expense keep a bar above the list; its sheet saves one expense for the ticked ones
 *   and marks them settled (`SettleBar`). Nothing is saved to the budget without the user. With a receipt reader the
 *   bar also offers "Mam paragon", which matches a receipt to the list before anything is ticked off.
 * - "Przenieś do zapasów" moves chosen bought items into the pantry, independently of the expense.
 * - "Wyczyść kupione" only removes the bought items; it says when some of them have no expense yet.
 */
export function ShoppingList({ userId, householdId, householdName, items, readAt, recipesHref, transferKey, expense, prices, packages, savedOffline, openedOffline = false }: {
  /** Whose changes wait on this device. */
  userId: string;
  householdId: string;
  householdName: string;
  items: readonly ShoppingRowData[];
  /** When the server read `items` (ISO). */
  readAt: string;
  recipesHref: string;
  /** Idempotency key for the first pantry transfer of this page; each answer brings the next one. */
  transferKey: string;
  /** What the expense sheet needs; `null` hides the bar (e.g. no access to the budget). */
  expense: ExpenseContext | null;
  /** What items to buy usually cost. Apart from `items` on purpose: the list saved on this device has no amounts. */
  prices?: ListPrices;
  /** The package size each item had last in the pantry, by item id. Not saved on this device either: moving needs a connection. */
  packages?: Readonly<Record<string, PackageSize>>;
  /** Whether this list stays on the device for opening it without a connection. */
  savedOffline: boolean;
  /** Shown from this device by the page the service worker opened. Goes back to the server's page when it can. */
  openedOffline?: boolean;
}) {
  const { state: sync, known, shown, connectionLost, check, add, removeAdded, flush, dismissNotices } = useShoppingSync({
    userId, householdId, items, readAt: openedOffline ? null : readAt, refresh: openedOffline ? leaveSavedPage : undefined,
  });
  useSavedList({ enabled: savedOffline, userId, householdId, householdName, readAt, items: known });
  const waiting = waitingReason(sync);
  // Only for a tick without JavaScript (or before it loads); its answer comes back with the page.
  const [postedCheck, postCheck] = useActionState(setShoppingItemCheckedAction, {});
  const [openId, setOpenId] = useState<string | null>(null);
  const [toggleNotice, setToggleNotice] = useState("");
  // Owned here, not by the sheet: the answer is shown above the list too, where it survives the sheet being closed
  // (a page without JavaScript comes back with it closed) or gone (the last item was removed meanwhile).
  const settleActionState = useOnlineAction(settleShoppingExpenseAction, { requestKey: expense?.requestKey ?? "" },
    ({ requestKey }) => ({ requestKey, error: connectionError }));
  const [settleState] = settleActionState;
  const [settleSeen, setSettleSeen] = useState<ExpenseState | null>(null);
  const [clearState, clearAction, clearing] = useOnlineAction(clearCheckedItemsAction, {}, () => ({ error: connectionError }));
  const [clearNoticeSeen, setClearNoticeSeen] = useState(clearState);
  const confirmRef = useRef<HTMLDetailsElement>(null);
  const [transferState, transferAction, transferring] = useOnlineAction(transferToPantryAction, { requestKey: transferKey },
    ({ requestKey }) => ({ requestKey, error: connectionError }));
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

  function toggle(item: ShownRow) {
    check(item.id, !item.checked);
    // Un-ticking clears the item's settlement; its expense stays in the budget, which is worth saying.
    setToggleNotice(item.checked && item.settled && item.expense
      ? `Wydatek „${item.expense.title}” zostaje w budżecie. Pozycja wróci do rozliczenia.` : "");
    setClearNoticeSeen(clearState);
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

  const aisles = aisleIds.map((aisle) => ({ aisle, items: toBuy.filter((item) => item.aisle === aisle) }));
  // Bought items count too: a tick must not move other aisles to the other column under the cursor.
  const secondColumn = secondColumnStart(aisleIds.map((aisle) => shown.filter((item) => item.aisle === aisle).length));
  const toTransfer = bought.filter(({ transferred }) => !transferred);
  const transferNotice = transferState.notice && transferState !== seenTransfer ? transferState.notice : null;
  // Shown on the board too: without JavaScript the page comes back with the sheet closed.
  const transferError = transferState.error && transferState !== seenTransfer ? transferState.error : null;
  const clearNotice = clearState.notice && clearState !== clearNoticeSeen ? clearState.notice : null;
  const unsettledNote = expense ? clearUnsettledNote(bought.length, unsettled.length) : null;
  const settleAnswer = !settleOpen && settleState !== settleSeen ? settleMessage(settleState) : null;

  const row = (item: ShownRow) => (
    <ShoppingRow key={item.id} item={item} price={item.checked || !prices?.[item.id] ? undefined : BigInt(prices[item.id])} open={openId === item.id} onToggle={toggle} onRemoveAdded={removeAdded} postCheck={postCheck}
      onOpenChange={(open) => setOpenId(open ? item.id : null)} />
  );

  return (
    <>
      <AutoRefresh refresh={openedOffline ? () => {
        // Waiting changes go first; the page is read again when they are saved. Not when they are someone else's by now.
        if (sync.changes.length === 0 || sync.trouble === "other_account") leaveSavedPage();
      } : undefined} />
      <QuickAdd householdId={householdId} onAdd={add} />
      {/* Always here, so nothing in it starts anew when something above the list comes or goes. */}
      <div className="shopping-aside shopping-aside-top">
        {showBar && (
          <SettleBar items={unsettled} toBuy={toBuy} knownIds={new Set(shown.map(({ id }) => id))} expense={expense} waiting={waiting}
            actionState={settleActionState} onOpenChange={(open) => {
            if (open) {
              setSettleSeen(settleState);
              flush();
            }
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
      </div>
      {shown.length === 0 ? (
        <div className="panel recipe-empty shopping-empty">
          <h2>Lista jest pusta</h2>
          <p>Dopisz wyżej, czego brakuje, albo dodaj składniki z przepisu — trafią do właściwych działów.</p>
          <Link className="secondary recipe-empty-action" href={recipesHref}>Wybierz przepis</Link>
        </div>
      ) : (
        <>
          <div className="panel shopping-board">
            {postedCheck.error && <p role="alert" className="form-error shopping-board-error">{postedCheck.error}</p>}
            {toggleNotice && <p role="status" className="form-notice shopping-board-error">{toggleNotice}</p>}
            {toBuy.length === 0 && <p className="shopping-done">Wszystko kupione. Nowe pozycje pojawią się tutaj.</p>}
            <div className="shopping-aisles" data-columns={secondColumn === null ? undefined : 2}>
              {aisles.map(({ aisle, items: inAisle }, index) => (
                <Fragment key={aisle}>
                  {index === secondColumn && <div className="shopping-column-break" />}
                  {inAisle.length > 0 && (
                    <section className="shopping-aisle" aria-labelledby={`aisle-${aisle}`}>
                      <div className="shopping-aisle-heading">
                        <h2 id={`aisle-${aisle}`}>{aisleLabels[aisle]}</h2>
                        <span>{inAisle.length}</span>
                      </div>
                      <ul className="shopping-items">{inAisle.map(row)}</ul>
                    </section>
                  )}
                </Fragment>
              ))}
            </div>
          </div>
          {bought.length === 0 && !hasEstimate(toBuy, prices) ? (
            <p className="panel shopping-aside shopping-aside-bottom shopping-aside-hint">Kupione pozycje będą tutaj.</p>
          ) : (
            <div className="panel shopping-aside shopping-aside-bottom">
              <ListEstimate items={toBuy} prices={prices} />
              {bought.length > 0 && (
                <details className="shopping-bought">
                  <summary>
                    <h2>Kupione ({bought.length})</h2>
                    <Chevron />
                  </summary>
                  <ul className="shopping-items">{bought.map(row)}</ul>
                  <div className="shopping-bought-actions">
                    {toTransfer.length > 0 && (
                      <PantryTransferSheet householdId={householdId} items={toTransfer} packages={packages} state={transferState} action={transferAction}
                        pending={transferring} fresh={transferState !== seenTransfer} waiting={waiting} onOpen={() => {
                          setSeenTransfer(transferState);
                          flush();
                        }} />
                    )}
                    {/* Open again when the bought items changed under the confirmation, also without JavaScript. */}
                    <details ref={confirmRef} className="shopping-clear" open={Boolean(clearState.stale)} onToggle={(event) => { if (event.currentTarget.open) flush(); }}>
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
                        {waiting && <p id="shopping-clear-waiting" className="expense-hint">{waiting}</p>}
                        <div className="shopping-clear-actions">
                          <button className="danger" disabled={clearing || Boolean(waiting)} aria-describedby={waiting ? "shopping-clear-waiting" : undefined}>{clearing ? "Czyszczenie…" : "Tak, wyczyść"}</button>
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
      )}
      <SyncTray state={sync} connectionLost={connectionLost} readAt={readAt} householdId={householdId}
        onDismiss={dismissNotices} onReturn={openedOffline ? reloadPage : undefined} />
    </>
  );
}
