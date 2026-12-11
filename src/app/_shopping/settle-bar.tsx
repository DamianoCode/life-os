"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ExpenseForm } from "@/app/budzet/expense-form";
import type { ReceiptReadBody } from "@/app/budzet/use-receipt-reader";
import { CategoryChip } from "@/app/icons";
import type { SavingsGoal } from "@/modules/budget/savings";
import { receiptMediaTypes } from "@/modules/budget/receipt/limits";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import type { ExpenseState } from "@/modules/budget/expense-input";
import { receiptDefaults, receiptGroups, receiptKey } from "@/modules/kitchen/receipt/groups";
import type { ShoppingReceiptLine } from "@/modules/kitchen/receipt/request";
import { settlementChoiceValue, settlementMaxItems, skippedOnOffer, unsettledLabel } from "@/modules/kitchen/settlement";
import { ReceiptMatch } from "./receipt-match";
import { shoppingCategory, shoppingReceipt } from "./shopping-receipt";
import type { ShoppingRowData } from "./shopping-row";

export type ExpenseContext = {
  householdId: string;
  month: string;
  today: string;
  requestKey: string;
  currentUserId: string;
  payers: { userId: string; name: string }[];
  goals: SavingsGoal[];
  availableMinor: bigint;
  /** "Ze zdjęcia" in the sheet and "Mam paragon" when the server has a receipt reader (`receiptFormOptions()`). */
  receipt: { pdf: boolean } | null;
};

/** The id of the bar; "Wyczyść kupione" opens its sheet from the confirmation. */
export const settleBarId = "shopping-settle";

/** Route Handler that reads a receipt with its lines matched to the list (`src/app/zakupy/paragon/route.ts`). */
const shoppingReceiptPath = "/zakupy/paragon";

const tooMany = (count: number) =>
  `Zaznaczono ${count} pozycji, a jeden wydatek rozlicza najwyżej ${settlementMaxItems}. Odznacz część i zapisz resztę osobnym wydatkiem.`;

const plural = new Intl.PluralRules("pl");
const positions = (count: number) => {
  const rule = plural.select(count);
  return `${count} ${rule === "one" ? "pozycję" : rule === "few" ? "pozycje" : "pozycji"}`;
};

/**
 * The bar above the list while some bought items have no expense ("3 kupione bez wydatku · Zapisz wydatek"), and
 * its sheet: the "Dodaj wydatek" form with Żywność and "Zakupy spożywcze" prefilled, plus the bought items without
 * an expense, all ticked. Saving records the expense and settles the ticked items in one go
 * (`settleShoppingExpenseAction`); the rest stays for the next expense. The draft lives only in this sheet.
 *
 * With a receipt reader the bar also offers "Mam paragon", even before anything is ticked off: a photo opens the sheet
 * and is read with its lines (`/zakupy/paragon`). The sheet then becomes "Z paragonu": the receipt's matches in groups
 * (`ReceiptMatch`), saved by the same action, which also ticks off the chosen items to buy and adds chosen lines that
 * are not on the list. Nothing changes before the save; closing the sheet or leaving the page changes nothing.
 *
 * `items` may be empty while the sheet is open (all settled just now): the list keeps it mounted until it closes,
 * so the saved notice stays in view. The action state belongs to the list, which also shows the answer when the sheet
 * is closed (`settleShoppingExpenseAction`).
 */
export function SettleBar({ items, toBuy, knownIds, expense, actionState, onOpenChange }: {
  /** Bought and without an expense. */
  items: readonly ShoppingRowData[];
  /** Still to buy: what a receipt may tick off. */
  toBuy: readonly ShoppingRowData[];
  /** Every item on the list now, to tell an item settled since the read from one deleted since. */
  knownIds: ReadonlySet<string>;
  expense: ExpenseContext;
  actionState: readonly [ExpenseState, (form: FormData) => void, boolean];
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const sectionRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [hydrated, setHydrated] = useState(false);
  // Items left out of this expense (`skippedOnOffer`): they stay out when a refused save changes the offer, and
  // everything starts ticked again only when the sheet opens or after a save.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  // The last read's lines, only in memory; `null` outside the "Z paragonu" sheet.
  const [lines, setLines] = useState<ShoppingReceiptLine[] | null>(null);
  // Ticks the person changed from what the receipt matched (`receiptDefaults`), and corrected names of added lines.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [names, setNames] = useState<ReadonlyMap<number, string>>(new Map());
  const [noLines, setNoLines] = useState(false);
  // A read filled the draft: the form stays, also with nothing bought to settle yet.
  const [receiptRead, setReceiptRead] = useState(false);
  const [pendingReceipt, setPendingReceipt] = useState<File | null>(null);
  const [open, setOpen] = useState(false);
  // "Mam paragon" asked for the sheet: opened once the form is mounted.
  const [openRequested, setOpenRequested] = useState(false);

  useEffect(() => setHydrated(true), []);

  useEffect(() => {
    if (!openRequested) return;
    setOpenRequested(false);
    const sheet = sectionRef.current?.querySelector<HTMLDetailsElement>("details.expense-sheet");
    // Opening fires the sheet's toggle handler, which shows the dialog and keeps "Mam paragon" for the focus to return to.
    if (sheet && !sheet.open) sheet.open = true;
    setOpen(true);
  }, [openRequested]);

  const skippedIds = skippedOnOffer(skipped, items.map(({ id }) => id));
  const chosen = items.filter(({ id }) => !skippedIds.has(id));

  function choose(id: string, include: boolean) {
    const ids = new Set(skippedIds);
    if (include) ids.delete(id);
    else ids.add(id);
    setSkipped(ids);
  }

  const groups = lines && receiptGroups(lines, items, toBuy, knownIds);
  const defaults = groups ? receiptDefaults(groups) : new Set<string>();
  const isChecked = (key: string) => defaults.has(key) !== toggled.has(key);
  function check(key: string, checked: boolean) {
    const next = new Set(toggled);
    if (checked === defaults.has(key)) next.delete(key);
    else next.add(key);
    setToggled(next);
  }

  let blocked: string | undefined;
  if (groups) {
    const count = [
      ...groups.toTick.map(({ item }) => receiptKey.toBuy(item.id)),
      ...groups.otherToBuy.map(({ id }) => receiptKey.toBuy(id)),
      ...groups.onReceipt.map(({ item }) => receiptKey.bought(item.id)),
      ...groups.notOnReceipt.map(({ id }) => receiptKey.bought(id)),
      ...groups.offList.map(({ index }) => receiptKey.added(index)),
    ].filter(isChecked).length;
    const unnamed = groups.offList.some(({ index, line }) => isChecked(receiptKey.added(index)) && !(names.get(index) ?? line.name).trim());
    blocked = count === 0 ? "Zaznacz co najmniej jedną pozycję, której dotyczy wydatek."
      : unnamed ? "Wpisz nazwę każdej zaznaczonej pozycji spoza listy."
      : count > settlementMaxItems ? tooMany(count) : undefined;
  } else {
    blocked = items.length === 0
      ? receiptRead ? "Na liście nie ma kupionych bez wydatku. Odhacz kupione na liście i wróć do szkicu wydatku."
        : "Wszystkie kupione pozycje mają już wydatek."
      : chosen.length === 0 ? "Zaznacz co najmniej jedną pozycję, której dotyczy wydatek."
      : chosen.length > settlementMaxItems ? tooMany(chosen.length) : undefined;
  }

  function onReceiptRead(body: ReceiptReadBody): string | void {
    // The sheet pauses the list's auto-refresh; the groups should start from the list as it is now.
    router.refresh();
    const read = Array.isArray(body.lines) ? body.lines as ShoppingReceiptLine[] : null;
    setToggled(new Set());
    setNames(new Map());
    setLines(read && read.length > 0 ? read : null);
    setNoLines(read !== null && read.length === 0);
    setReceiptRead(true);
    if (!read) return;
    if (read.length === 0) return "Wypełniono pola z paragonu, ale nie rozpoznano na nim pozycji. Zaznacz je ręcznie i sprawdź przed zapisem.";
    const matched = read.filter(({ itemId }) => itemId !== null).length;
    return `Wypełniono pola z paragonu i dopasowano do listy ${positions(matched)} z ${read.length}. Sprawdź je przed zapisem.`;
  }

  function openWithReceipt(file: File) {
    setPendingReceipt(file);
    setOpenRequested(true);
  }

  const settling = items.length > 0;
  // The form (and its draft) lives while there is something to settle, the sheet is open or holds a receipt. Without
  // them it goes, as before "Mam paragon": a read still in flight is then aborted and fills nothing.
  const formMounted = settling || open || openRequested || pendingReceipt !== null || lines !== null || receiptRead;
  const accept = (expense.receipt?.pdf ? receiptMediaTypes : receiptMediaTypes.filter((type) => type !== "application/pdf")).join(",");

  return (
    <section ref={sectionRef} id={settleBarId} className="panel shopping-settle" aria-label={settling ? "Kupione bez wydatku" : "Paragon z zakupów"}>
      <CategoryChip category="food" />
      <p className="shopping-settle-text">{settling ? unsettledLabel(items.length) : lines ? "Paragon do sprawdzenia" : "Masz paragon? Odhaczy kupione z listy."}</p>
      {expense.receipt && hydrated && (
        <>
          <button type="button" className="secondary shopping-receipt-start" onClick={() => fileRef.current?.click()}>Mam paragon</button>
          <input ref={fileRef} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Lets the same file be chosen again.
              event.target.value = "";
              if (file) openWithReceipt(file);
            }} />
        </>
      )}
      {formMounted && <ExpenseForm householdId={expense.householdId} month={expense.month} today={expense.today} requestKey={expense.requestKey}
        payers={expense.payers} currentUserId={expense.currentUserId} goals={expense.goals} availableMinor={expense.availableMinor}
        defaultCategory={shoppingCategory} defaultTitle="Zakupy spożywcze" draftScope="shopping"
        receipt={expense.receipt} adaptReceipt={shoppingReceipt} receiptPath={shoppingReceiptPath} onReceiptRead={onReceiptRead}
        receiptHint="Wypełni kwotę i dopasuje pozycje do listy, nic nie zapisze. Trwa dłużej niż w Budżecie."
        pendingReceipt={pendingReceipt} onPendingReceiptTaken={() => setPendingReceipt(null)} openerHidden={!settling && !lines && !receiptRead}
        actionState={actionState} onSaved={() => {
          setSkipped(new Set());
          setLines(null);
          setNoLines(false);
          setReceiptRead(false);
        }}
        openLabel="Zapisz wydatek" heading={lines ? "Z paragonu" : "Wydatek za zakupy"} blocked={blocked}
        onOpenChange={(isOpen) => {
          // Each opening starts from what the list says now.
          if (isOpen) setSkipped(new Set());
          setOpen(isOpen);
          onOpenChange(isOpen);
        }}>
        <legend>{groups ? "Pozycje z paragonu" : "Pozycje w tym wydatku"}</legend>
        {groups ? (
          <ReceiptMatch groups={groups} isChecked={isChecked} onCheck={check} names={names}
            onName={(index, name) => setNames(new Map(names).set(index, name))} />
        ) : (
          <>
            {noLines && <p className="expense-hint">Na paragonie nie rozpoznano pozycji. Zaznacz kupione ręcznie.</p>}
            {items.length > 0 && (
              <ul className="settle-items" aria-label="Kupione bez wydatku do rozliczenia">
                {items.map((item) => {
                  const amount = formatQuantity(item.quantity, item.unit);
                  return (
                    <li key={item.id}>
                      <label className="settle-item">
                        <input type="checkbox" name="item" value={settlementChoiceValue({ id: item.id, checkedAt: item.checkedAt ?? "" })} checked={!skippedIds.has(item.id)}
                          data-controlled={String(!skippedIds.has(item.id))}
                          onChange={(event) => choose(item.id, event.target.checked)} />
                        <span className="settle-item-name">{item.name}</span>
                        {amount && <>{" "}<span className="settle-item-amount">{amount}</span></>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </ExpenseForm>}
    </section>
  );
}
