"use client";

import { useId, useState } from "react";
import { guessAisle } from "@/modules/kitchen/aisles";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import type { ReceiptGroups } from "@/modules/kitchen/receipt/groups";
import { receiptKey } from "@/modules/kitchen/receipt/groups";
import type { ShoppingReceiptLine } from "@/modules/kitchen/receipt/request";
import { addedFieldNames, settlementChoiceValue, toBuyChoiceValue } from "@/modules/kitchen/settlement";
import { aisleLabels } from "@/modules/kitchen/vocabulary";
import type { ShoppingRowData } from "./shopping-row";

/** "na paragonie: Mleko UHT 3,2% · 3,49 zł". */
function lineNote(line: ShoppingReceiptLine) {
  return `na paragonie: ${line.receiptName}${line.amount ? ` · ${line.amount}` : ""}`;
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

type Checkbox = { name: "buy" | "item"; value: string; key: string };

/**
 * The receipt's groups in the "Z paragonu" sheet, as fields of the expense form: `buy` (items to buy to tick off),
 * `item` (bought items to settle) and `add` with the line's name, quantity and unit (lines to add to the list).
 * A wrong match is fixed by unticking it and ticking the right item among "Inne pozycje z listy".
 */
export function ReceiptMatch({ groups, isChecked, onCheck, names, onName }: {
  groups: ReceiptGroups<ShoppingRowData>;
  isChecked: (key: string) => boolean;
  onCheck: (key: string, checked: boolean) => void;
  /** Off-list names as the person corrected them, by line index; the rest keep the read's name. */
  names: ReadonlyMap<number, string>;
  onName: (index: number, name: string) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();

  function itemRow(item: ShoppingRowData, field: Checkbox, line?: ShoppingReceiptLine) {
    const checked = isChecked(field.key);
    const amount = formatQuantity(item.quantity, item.unit);
    return (
      <li key={field.key}>
        <label className="settle-item receipt-item">
          <input type="checkbox" name={field.name} value={field.value} checked={checked} data-controlled={String(checked)}
            onChange={(event) => onCheck(field.key, event.target.checked)} />
          <span className="settle-item-name">
            {item.name}
            {line && <span className="receipt-line-note">{lineNote(line)}</span>}
          </span>
          {amount && <>{" "}<span className="settle-item-amount">{amount}</span></>}
        </label>
      </li>
    );
  }

  const toBuy = (item: ShoppingRowData): Checkbox =>
    ({ name: "buy", value: toBuyChoiceValue({ id: item.id, updatedAt: item.updatedAt }), key: receiptKey.toBuy(item.id) });
  const bought = (item: ShoppingRowData): Checkbox =>
    ({ name: "item", value: settlementChoiceValue({ id: item.id, checkedAt: item.checkedAt ?? "" }), key: receiptKey.bought(item.id) });

  return (
    <div className="receipt-groups">
      {groups.toTick.length > 0 && (
        <Group title="Z listy, do odhaczenia" hint="Odhaczą się razem z zapisem wydatku.">
          {groups.toTick.map(({ item, line }) => itemRow(item, toBuy(item), line))}
        </Group>
      )}
      {groups.onReceipt.length > 0 && (
        <Group title="Już odhaczone, na paragonie">
          {groups.onReceipt.map(({ item, line }) => itemRow(item, bought(item), line))}
        </Group>
      )}
      {groups.notOnReceipt.length > 0 && (
        <Group title="Odhaczone, ale nie ma ich na paragonie"
          hint="Pewnie z innego sklepu. Zostaną kupione i poczekają na swój wydatek, chyba że je zaznaczysz.">
          {groups.notOnReceipt.map((item) => itemRow(item, bought(item)))}
        </Group>
      )}
      {groups.offList.length > 0 && (
        <Group title="Spoza listy" hint="Zaznaczone trafią na listę jako kupione z tym wydatkiem, np. żeby potem przenieść je do zapasów.">
          {groups.offList.map(({ index, line }) => {
            const key = receiptKey.added(index);
            const checked = isChecked(key);
            const name = names.get(index) ?? line.name;
            const fields = addedFieldNames(index);
            const amount = formatQuantity(line.quantity, line.unit);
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
                        aria-describedby={`${moreId}-aisle-${index}`} onChange={(event) => onName(index, event.target.value)} />
                    </label>
                    <span id={`${moreId}-aisle-${index}`} className="expense-hint">Dział: {aisleLabels[guessAisle(name)]}</span>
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
                {groups.otherToBuy.map((item) => itemRow(item, toBuy(item)))}
              </ul>
            </div>
          )}
          {/* Ticked items stay in the form while the group is folded. */}
          {!moreOpen && groups.otherToBuy.filter((item) => isChecked(receiptKey.toBuy(item.id))).map((item) => (
            <input key={item.id} type="hidden" name="buy" value={toBuy(item).value} />
          ))}
        </div>
      )}
    </div>
  );
}
