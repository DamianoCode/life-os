"use client";

import { FormMessage } from "@/app/forms";
import {
  correctShopAction, deletePriceAction, joinProductsAction, renameProductAction, splitNameAction, type PriceFormState,
} from "@/modules/kitchen/prices/actions";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";

const usePriceAction = (action: (state: PriceFormState, form: FormData) => Promise<PriceFormState>) =>
  useOnlineAction<PriceFormState>(action, {}, () => ({ error: connectionError }));

type Option = { id: string; name: string };

/** Name, joining and splitting of one product. Works without JavaScript. */
export function ProductEdit({ productId, name, joined, similar, others }: {
  productId: string; name: string;
  joined: { nameKey: string; label: string }[];
  /** Products that share a word with this one come first. */
  similar: Option[]; others: Option[];
}) {
  const [renamed, rename, renaming] = usePriceAction(renameProductAction);
  const [joinState, join, joining] = usePriceAction(joinProductsAction);
  const [splitState, split, splitting] = usePriceAction(splitNameAction);
  const option = ({ id, name: label }: Option) => <option key={id} value={id}>{label}</option>;
  return (
    <div className="price-edit">
      <form action={rename} className="field-stack">
        <input type="hidden" name="productId" value={productId} />
        <label>Nazwa produktu<input key={name} name="name" defaultValue={name} maxLength={120} required autoComplete="off" /></label>
        <FormMessage state={renamed} />
        <button className="secondary" disabled={renaming}>{renaming ? "Zapisywanie…" : "Zapisz nazwę"}</button>
      </form>
      {similar.length + others.length > 0 && (
        <form action={join} className="field-stack">
          <input type="hidden" name="productId" value={productId} />
          <label>To samo co
            <select name="otherId" required defaultValue="">
              <option value="" disabled>Wybierz produkt</option>
              {similar.length > 0 ? <>
                <optgroup label="Podobne nazwy">{similar.map(option)}</optgroup>
                {others.length > 0 && <optgroup label="Pozostałe">{others.map(option)}</optgroup>}
              </> : others.map(option)}
            </select>
          </label>
          <p className="expense-hint">Ceny obu produktów będą razem pod nazwą „{name}”, także z następnych paragonów.</p>
          <FormMessage state={joinState} />
          <button className="secondary" disabled={joining}>{joining ? "Łączenie…" : "Połącz"}</button>
        </form>
      )}
      {/* Its own state: the notice stays when the last joined name is gone. */}
      {(joined.length > 0 || splitState.error || splitState.notice) && (
        <div className="price-joined">
          {joined.length > 0 && <h3>Połączone nazwy</h3>}
          <ul>
            {joined.map(({ nameKey, label }) => (
              <li key={nameKey}>
                <span>{label}</span>
                <form action={split}>
                  <input type="hidden" name="productId" value={productId} />
                  <input type="hidden" name="nameKey" value={nameKey} />
                  <button className="quiet" disabled={splitting} aria-label={`Rozłącz: ${label}`}>Rozłącz</button>
                </form>
              </li>
            ))}
          </ul>
          <FormMessage state={splitState} />
        </div>
      )}
    </div>
  );
}

export type PurchaseRow = {
  id: string; expenseId: string; day: string; shop: string | null; receiptName: string; amount: string | null; main: string; second: string | null;
};

/** Every purchase, newest first: the chart's data as a table, with the corrections of each one under it. */
export function PurchaseTable({ productId, householdId, rows, baseText, shops }: {
  productId: string; householdId: string; rows: PurchaseRow[]; baseText: string | null; shops: string[];
}) {
  const [shopState, saveShop, savingShop] = usePriceAction(correctShopAction);
  const [deleteState, remove, removing] = usePriceAction(deletePriceAction);
  return (
    <>
      <FormMessage state={shopState} />
      <FormMessage state={deleteState} />
      <datalist id="price-shops">{shops.map((shop) => <option key={shop} value={shop} />)}</datalist>
      <table className="price-table">
        <caption className="sr-only">Zakupy od najnowszego{baseText && `, cena porównywalna ${baseText}`}</caption>
        <thead><tr><th scope="col">Zakup</th><th scope="col">Cena</th></tr></thead>
        {rows.map((row) => (
          <tbody key={row.id}>
            <tr>
              <th scope="row">
                {row.day} · {row.shop ?? "sklep nieznany"}
                <span>{row.receiptName}{row.amount && ` · ${row.amount}`}</span>
              </th>
              <td>{row.main}{row.second && <span>{row.second}</span>}</td>
            </tr>
            <tr className="price-fix">
              <td colSpan={2}>
                <details>
                  <summary aria-label={`Popraw zakup ${row.day}`}>Popraw</summary>
                  <form action={saveShop} className="field-stack">
                    <input type="hidden" name="productId" value={productId} />
                    <input type="hidden" name="expenseId" value={row.expenseId} />
                    <label>Sklep<input key={row.shop} name="shop" list="price-shops" defaultValue={row.shop ?? ""} maxLength={60} required autoComplete="off" /></label>
                    {row.shop && (
                      <label className="price-always">
                        <input type="checkbox" name="always" />
                        <span>Zmień wszędzie, gdzie jest „{row.shop}”, także na następnych paragonach</span>
                      </label>
                    )}
                    <button className="secondary" disabled={savingShop}>{savingShop ? "Zapisywanie…" : "Zapisz sklep"}</button>
                  </form>
                  <details className="price-delete">
                    <summary>Usuń tę cenę</summary>
                    <form action={remove}>
                      <input type="hidden" name="productId" value={productId} />
                      <input type="hidden" name="householdId" value={householdId} />
                      <input type="hidden" name="entryId" value={row.id} />
                      <p>Zniknie tylko z cen. Wydatek zostanie w budżecie bez zmian.</p>
                      <button className="danger" disabled={removing}>{removing ? "Usuwanie…" : "Tak, usuń"}</button>
                    </form>
                  </details>
                </details>
              </td>
            </tr>
          </tbody>
        ))}
      </table>
    </>
  );
}
