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
import { receiptDefaults, receiptGroups, receiptKey, receiptKeys } from "@/modules/kitchen/receipt/groups";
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
 * With a receipt reader the bar also offers "Mam paragon", even before anything is ticked off, and the sheet "Dopasuj z
 * paragonu": a photo is read with its lines (`/zakupy/paragon`, slower and dearer). The sheet then becomes "Z paragonu":
 * the receipt's matches in groups (`ReceiptMatch`), saved by the same action, which also ticks off the chosen items to
 * buy, adds chosen lines that are not on the list and keeps the prices (`src/modules/kitchen/prices/`). "Ze zdjęcia" in the sheet stays the budget's cheap read of five
 * fields. Nothing changes before the save; closing the sheet or leaving the page changes nothing.
 *
 * `items` may be empty while the sheet is open (all settled just now): the list keeps it mounted until it closes,
 * so the saved notice stays in view. The action state belongs to the list, which also shows the answer when the sheet
 * is closed (`settleShoppingExpenseAction`).
 */
export function SettleBar({ items, toBuy, knownIds, expense, waiting, actionState, onOpenChange }: {
  /** Bought and without an expense. */
  items: readonly ShoppingRowData[];
  /** Still to buy: what a receipt may tick off. */
  toBuy: readonly ShoppingRowData[];
  /** Every item on the list now, to tell an item settled since the read from one deleted since. */
  knownIds: ReadonlySet<string>;
  expense: ExpenseContext;
  /** Why nothing can be saved or read yet: ticks still on their way to the server (`waitingReason`). */
  waiting?: string;
  actionState: readonly [ExpenseState, (form: FormData) => void, boolean];
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const sectionRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const matchFileRef = useRef<HTMLInputElement>(null);
  const [hydrated, setHydrated] = useState(false);
  // Without a receipt: items left out of this expense (`skippedOnOffer`); they stay out when a refused save changes the
  // offer, and everything starts ticked again only when the sheet opens or after a save.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  // After a read with lines that matched nothing to compare (no lines, total only): only what the person ticks, nothing
  // by default, kept while the sheet is closed. Bought items may come from several shops; one receipt is not all of them.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  // The last read's lines, only in memory; `null` outside the "Z paragonu" sheet.
  const [lines, setLines] = useState<ShoppingReceiptLine[] | null>(null);
  const [seller, setSeller] = useState<string | null>(null);
  // The person's ticks in "Z paragonu" by item id or line (`receiptKey`), over what the receipt matched; corrected names.
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [names, setNames] = useState<ReadonlyMap<number, string>>(new Map());
  const [noLines, setNoLines] = useState(false);
  // A read with lines filled the draft: the form stays, also with nothing bought to settle yet.
  const [receiptRead, setReceiptRead] = useState(false);
  // The sheet was opened by "Mam paragon": with nothing bought, the blocked text speaks of ticking, not of expenses.
  const [viaReceipt, setViaReceipt] = useState(false);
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
  const plainChecked = (id: string) => (picked ? picked.has(id) : !skippedIds.has(id));
  const chosen = items.filter(({ id }) => plainChecked(id));

  function choose(id: string, include: boolean) {
    const ids = new Set(picked ?? skippedIds);
    if (include === Boolean(picked)) ids.add(id);
    else ids.delete(id);
    if (picked) setPicked(ids);
    else setSkipped(ids);
  }

  const groups = lines && receiptGroups(lines, items, toBuy, knownIds);
  const defaults = groups ? receiptDefaults(groups) : new Set<string>();
  const isChecked = (key: string) => choices.get(key) ?? defaults.has(key);
  const check = (key: string, checked: boolean) => setChoices(new Map(choices).set(key, checked));

  let blocked: string | undefined;
  if (groups) {
    const count = receiptKeys(groups).filter(isChecked).length;
    const unnamed = groups.offList.some(({ index, line }) => isChecked(receiptKey.line(index)) && !(names.get(index) ?? line.name).trim());
    blocked = count === 0 ? "Zaznacz co najmniej jedną pozycję, której dotyczy wydatek."
      : unnamed ? "Wpisz nazwę każdej zaznaczonej pozycji spoza listy."
      : count > settlementMaxItems ? tooMany(count) : undefined;
  } else {
    blocked = items.length === 0
      ? receiptRead || viaReceipt ? "Na liście nie ma kupionych bez wydatku. Odhacz kupione na liście i wróć do szkicu wydatku."
        : "Wszystkie kupione pozycje mają już wydatek."
      : chosen.length === 0 ? "Zaznacz co najmniej jedną pozycję, której dotyczy wydatek."
      : chosen.length > settlementMaxItems ? tooMany(chosen.length) : undefined;
  }

  // The server settles and matches its own list, so the ticks of this one must be there first.
  if (waiting) blocked = waiting;

  function onLinesRead(body: ReceiptReadBody): string {
    // The sheet pauses the list's auto-refresh; the groups should start from the list as it is now.
    router.refresh();
    const read = Array.isArray(body.lines) ? body.lines as ShoppingReceiptLine[] : null;
    setChoices(new Map());
    setNames(new Map());
    setReceiptRead(true);
    if (read && read.length > 0) {
      setLines(read);
      setSeller(typeof body.seller === "string" ? body.seller : null);
      setPicked(null);
      setNoLines(false);
      const matched = read.filter(({ itemId }) => itemId !== null).length;
      return `Wypełniono pola z paragonu i dopasowano do listy ${positions(matched)} z ${read.length}. Sprawdź je przed zapisem.`;
    }
    // Nothing to match: start from nothing ticked rather than from every bought item.
    setLines(null);
    setPicked(new Set());
    setNoLines(read !== null);
    return read
      ? "Wypełniono pola z paragonu, ale nie rozpoznano na nim pozycji. Zaznacz je ręcznie i sprawdź przed zapisem."
      : "Wypełniono pola z paragonu bez pozycji. Zaznacz je ręcznie i sprawdź uwagi przed zapisem.";
  }

  function openWithReceipt(file: File) {
    setPendingReceipt(file);
    setViaReceipt(true);
    setOpenRequested(true);
  }

  const settling = items.length > 0;
  // The form (and its draft) lives while there is something to settle, the sheet is open or holds a receipt. Without
  // them it goes, as before "Mam paragon": a read still in flight is then aborted and fills nothing.
  const formMounted = settling || open || openRequested || pendingReceipt !== null || lines !== null || receiptRead;
  const accept = (expense.receipt?.pdf ? receiptMediaTypes : receiptMediaTypes.filter((type) => type !== "application/pdf")).join(",");
  const fileInput = (ref: React.RefObject<HTMLInputElement | null>, onFile: (file: File) => void) => (
    <input ref={ref} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true"
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Lets the same file be chosen again.
        event.target.value = "";
        if (file) onFile(file);
      }} />
  );

  return (
    <section ref={sectionRef} id={settleBarId} className="panel shopping-settle" aria-label={settling ? "Kupione bez wydatku" : "Paragon z zakupów"}>
      <CategoryChip category="food" />
      <p className="shopping-settle-text">{settling ? unsettledLabel(items.length) : lines ? "Paragon do sprawdzenia" : "Masz paragon? Odhaczy kupione z listy."}</p>
      {expense.receipt && hydrated && (
        <>
          <button type="button" className="secondary shopping-receipt-start" onClick={() => fileRef.current?.click()}>Mam paragon</button>
          {fileInput(fileRef, openWithReceipt)}
        </>
      )}
      {formMounted && <ExpenseForm householdId={expense.householdId} month={expense.month} today={expense.today} requestKey={expense.requestKey}
        payers={expense.payers} currentUserId={expense.currentUserId} goals={expense.goals} availableMinor={expense.availableMinor}
        defaultCategory={shoppingCategory} defaultTitle="Zakupy spożywcze" draftScope="shopping"
        receipt={expense.receipt} adaptReceipt={shoppingReceipt}
        receiptRead={{
          path: shoppingReceiptPath, onRead: onLinesRead, pending: waiting ? null : pendingReceipt, onPendingTaken: () => setPendingReceipt(null),
          openerHidden: !settling && !lines && !receiptRead,
        }}
        actionState={actionState} onSaved={() => {
          setSkipped(new Set());
          setPicked(null);
          setLines(null);
          setChoices(new Map());
          setNames(new Map());
          setNoLines(false);
          setReceiptRead(false);
          setViaReceipt(false);
        }}
        openLabel="Zapisz wydatek" heading={lines ? "Z paragonu" : "Wydatek za zakupy"} blocked={blocked}
        onOpenChange={(isOpen) => {
          // Each opening starts from what the list says now, unless a receipt asked to choose by hand.
          if (isOpen && !picked) setSkipped(new Set());
          // A receipt still waiting for the connection is not read behind a closed sheet.
          if (!isOpen) setPendingReceipt(null);
          setOpen(isOpen);
          onOpenChange(isOpen);
        }}>
        <legend>{groups ? "Pozycje z paragonu" : "Pozycje w tym wydatku"}</legend>
        {expense.receipt && hydrated && (
          <div className="receipt-match-start">
            <button type="button" className="secondary" aria-describedby="shopping-match-hint" onClick={() => matchFileRef.current?.click()}>
              Dopasuj z paragonu
            </button>
            <span id="shopping-match-hint" className="expense-hint">
              Odczyta też pozycje i dopasuje je do listy. Trwa dłużej i kosztuje więcej niż „Ze zdjęcia”.
            </span>
            {fileInput(matchFileRef, setPendingReceipt)}
          </div>
        )}
        {groups ? (
          <ReceiptMatch lines={lines!} seller={seller} groups={groups} isChecked={isChecked} onCheck={check} names={names}
            onName={(index, name) => setNames(new Map(names).set(index, name))} />
        ) : (
          <>
            {noLines && <p className="expense-hint">Na paragonie nie rozpoznano pozycji. Zaznacz kupione ręcznie.</p>}
            {items.length > 0 && (
              <ul className="settle-items" aria-label="Kupione bez wydatku do rozliczenia">
                {items.map((item) => {
                  const amount = formatQuantity(item.quantity, item.unit);
                  const checked = plainChecked(item.id);
                  return (
                    <li key={item.id}>
                      <label className="settle-item">
                        <input type="checkbox" name="item" value={settlementChoiceValue({ id: item.id, checkedAt: item.checkedAt ?? "" })} checked={checked}
                          data-controlled={String(checked)}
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
