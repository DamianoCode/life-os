import type { ListPrices } from "@/modules/kitchen/prices/service";
import { plural } from "../_recipes/recipe-text";

export const itemCount = (count: number) => `${count} ${plural(count, "pozycja", "pozycje", "pozycji")}`;

export const hasEstimate = (items: readonly { id: string }[], prices?: ListPrices) => items.some(({ id }) => prices?.[id]);

/** "Szacowana suma: ok. 85 zł · bez cen: 4 pozycje", in whole złoty: the prices behind it are only usual ones. */
export function ListEstimate({ items, prices }: { items: readonly { id: string }[]; prices?: ListPrices }) {
  const known = items.flatMap(({ id }) => prices?.[id] ? [BigInt(prices[id])] : []);
  if (known.length === 0) return null;
  const zloty = known.reduce((sum, price) => sum + price, 50n) / 100n;
  return (
    <p className="shopping-estimate">
      Szacowana suma: <strong>ok. {String(zloty > 0n ? zloty : 1n)} zł</strong>
      {known.length < items.length && <> · bez cen: {itemCount(items.length - known.length)}</>}
    </p>
  );
}
