"use client";

import { useId, useState } from "react";
import { guessAisle } from "@/modules/kitchen/aisles";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import { priceFieldNames } from "@/modules/kitchen/prices/input";
import { currentVersion, receiptKey, receiptPriceLines, type MatchedEntry, type ReceiptGroups } from "@/modules/kitchen/receipt/groups";
import type { ShoppingReceiptLine } from "@/modules/kitchen/receipt/request";
import { addedFieldNames, boughtFieldNames, settlementChoiceValue, toBuyChoiceValue } from "@/modules/kitchen/settlement";
import { aisleLabels } from "@/modules/kitchen/vocabulary";
import type { ShoppingRowData } from "./shopping-row";

/**
 * "na paragonie: Mleko UHT 3,2% · 3,49 zł". With `bought`, also the amount the save keeps for a matched item:
 * "· z paragonu 0,535 kg", or "· z paragonu 2 (bez jednostki)" when the receipt gave no unit.
 */
function lineNote(line: ShoppingReceiptLine, bought = false) {
  const amount = bought && line.quantity !== null
    ? ` · z paragonu ${formatQuantity(line.quantity, line.unit)}${line.unit ? "" : " (bez jednostki)"}` : "";
  return `na paragonie: ${line.receiptName}${line.amount ? ` · ${line.amount}` : ""}${amount}`;
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="receipt-group" role="group" aria-labelledby={id}>
      <h3 id={id} className="receipt-group-title">{title}</h3>
      {hint && <p className="expense-hint receipt-group-hint">{hint}</p>}
      <ul className="settle-items">{children}</ul>
    </div>
  );
}

/** The form field of an item: `buy` (to tick off) or `item` (bought, to settle), with the version the save checks. */
function field(item: ShoppingRowData, version: string) {
  return item.checked
    ? { name: "item", value: settlementChoiceValue({ id: item.id, checkedAt: version }) }
    : { name: "buy", value: toBuyChoiceValue({ id: item.id, updatedAt: version }) };
}

/**
 * The receipt's groups in the "Z paragonu" sheet, as fields of the expense form: `buy` (items to buy to tick off),
 * `item` (bought items to settle) and `add` with the line's name, quantity and unit (lines to add to the list). A ticked
 * matched item also sends the line's amount (`boughtQuantity.ID`, `boughtUnit.ID`), kept for "Przenieś do zapasów".
 * A wrong match is fixed by unticking it and ticking the right item among "Inne pozycje z listy". An item changed since
 * the read is unticked with a note; ticked anyway, it sends the version read with the receipt and the save refuses it.
 * The prices of all lines go in one field (`receiptPriceLines`); a checkbox leaves out those of unticked lines.
 */
export function ReceiptMatch({ lines, seller, groups, isChecked, onCheck, names, onName }: {
  /** The whole read, for the prices kept with the expense. */
  lines: readonly ShoppingReceiptLine[];
  seller: string | null;
  groups: ReceiptGroups<ShoppingRowData>;
  isChecked: (key: string) => boolean;
  onCheck: (key: string, checked: boolean) => void;
  /** Off-list names as the person corrected them, by line index; the rest keep the read's name. */
  names: ReadonlyMap<number, string>;
  onName: (index: number, name: string) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const nameId = useId();
  const [allPrices, setAllPrices] = useState(true);
  const prices = receiptPriceLines(lines, groups, isChecked, names);
  const unticked = prices.filter(({ chosen }) => !chosen).length;

  function itemRow(item: ShoppingRowData, version: string, line?: ShoppingReceiptLine, changed = false) {
    const key = receiptKey.item(item.id);
    const checked = isChecked(key);
    const amount = formatQuantity(item.quantity, item.unit);
    const { name, value } = field(item, version);
    return (
      <li key={key}>
        <label className="settle-item receipt-item">
          <input type="checkbox" name={name} value={value} checked={checked} data-controlled={String(checked)}
            onChange={(event) => onCheck(key, event.target.checked)} />
          <span className="settle-item-name">
            {item.name}
            {line && <span className="receipt-line-note">{lineNote(line, true)}</span>}
            {changed && <span className="receipt-line-note receipt-line-changed">zmieniona od odczytu, sprawdź</span>}
          </span>
          {amount && <>{" "}<span className="settle-item-amount">{amount}</span></>}
        </label>
        {/* What the receipt says was bought: saved next to the list's amount, suggested by "Przenieś do zapasów". */}
        {/* With the name shown here: renamed to another product meanwhile, the save refuses to give it this amount. */}
        {checked && line && line.quantity !== null && <>
          <input type="hidden" name={boughtFieldNames(item.id).name} value={item.name} />
          <input type="hidden" name={boughtFieldNames(item.id).quantity} value={String(line.quantity)} />
          {line.unit && <input type="hidden" name={boughtFieldNames(item.id).unit} value={line.unit} />}
        </>}
      </li>
    );
  }
  const matchedRow = ({ item, line, version, changed }: MatchedEntry<ShoppingRowData>) => itemRow(item, version, line, changed);

  return (
    <div className="receipt-groups">
      {groups.toTick.length > 0 && (
        <Group title="Z listy, do odhaczenia" hint="Odhaczą się razem z zapisem wydatku.">{groups.toTick.map(matchedRow)}</Group>
      )}
      {groups.onReceipt.length > 0 && (
        <Group title="Już odhaczone, na paragonie">{groups.onReceipt.map(matchedRow)}</Group>
      )}
      {groups.notOnReceipt.length > 0 && (
        <Group title="Odhaczone, ale nie ma ich na paragonie"
          hint="Pewnie z innego sklepu. Zostaną kupione i poczekają na swój wydatek, chyba że je zaznaczysz.">
          {groups.notOnReceipt.map((item) => itemRow(item, currentVersion(item)))}
        </Group>
      )}
      {groups.offList.length > 0 && (
        <Group title="Spoza listy" hint="Zaznaczone trafią na listę jako kupione z tym wydatkiem, np. żeby potem przenieść je do zapasów.">
          {groups.offList.map(({ index, line }) => {
            const key = receiptKey.line(index);
            const checked = isChecked(key);
            const name = names.get(index) ?? line.name;
            const fields = addedFieldNames(index);
            const amount = formatQuantity(line.quantity, line.unit);
            const aisleId = `${nameId}-aisle-${index}`;
            return (
              <li key={key} className="receipt-added">
                <label className="settle-item receipt-item">
                  <input type="checkbox" name="add" value={String(index)} checked={checked} data-controlled={String(checked)}
                    onChange={(event) => onCheck(key, event.target.checked)} />
                  <span className="settle-item-name">
                    Dopisz: {name || line.receiptName}
                    <span className="receipt-line-note">{lineNote(line)}</span>
                  </span>
                  {amount && <>{" "}<span className="settle-item-amount">{amount}</span></>}
                </label>
                {checked && (
                  <div className="receipt-added-name">
                    <label>Nazwa na liście
                      <input name={fields.name} value={name} maxLength={120} required data-controlled={name}
                        aria-describedby={aisleId} onChange={(event) => onName(index, event.target.value)} />
                    </label>
                    <span id={aisleId} className="expense-hint">Dział: {aisleLabels[guessAisle(name)]}</span>
                  </div>
                )}
                {checked && line.quantity !== null && <input type="hidden" name={fields.quantity} value={String(line.quantity)} />}
                {checked && line.unit && <input type="hidden" name={fields.unit} value={line.unit} />}
              </li>
            );
          })}
        </Group>
      )}
      {groups.otherToBuy.length > 0 && (
        <div className="receipt-group receipt-group-more">
          <button type="button" className="quiet" aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined}
            onClick={() => setMoreOpen(!moreOpen)}>
            Inne pozycje z listy ({groups.otherToBuy.length})
          </button>
          {moreOpen && (
            <div id={moreId}>
              <p className="expense-hint receipt-group-hint">Paragon ich nie dopasował. Zaznacz te, które też kupiono.</p>
              <ul className="settle-items" aria-label="Inne pozycje z listy">
                {groups.otherToBuy.map((item) => itemRow(item, currentVersion(item)))}
              </ul>
            </div>
          )}
          {/* Ticked items stay in the form while the group is folded. */}
          {!moreOpen && groups.otherToBuy.filter((item) => isChecked(receiptKey.item(item.id))).map((item) => {
            const { name, value } = field(item, currentVersion(item));
            return <input key={item.id} type="hidden" name={name} value={value} />;
          })}
        </div>
      )}
      {prices.length > 0 && (
        <div className="receipt-prices">
          <input type="hidden" name={priceFieldNames.lines} value={JSON.stringify(prices)} />
          <input type="hidden" name={priceFieldNames.seller} value={seller ?? ""} />
          {unticked > 0 ? (
            <label className="settle-item receipt-item">
              <input type="checkbox" name={priceFieldNames.all} checked={allPrices} data-controlled={String(allPrices)}
                onChange={(event) => setAllPrices(event.target.checked)} />
              <span className="settle-item-name">
                Zapisz też ceny niezaznaczonych pozycji
                <span className="receipt-line-note">Nie trafią na listę. Ceny zaznaczonych zapiszą się zawsze i będą w Zakupy → Ceny.</span>
              </span>
            </label>
          ) : <p className="expense-hint">Ceny pozycji zapiszą się razem z wydatkiem i będą w Zakupy → Ceny.</p>}
        </div>
      )}
    </div>
  );
}
