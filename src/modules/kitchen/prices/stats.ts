/** What the collected prices say about a product. Pure: everything is worked out from the lines when read. */
import { addDays } from "../../../lib/iso-day";
import type { IngredientUnit } from "../vocabulary";
import { measureLine, pricePerBase, type LineMeasure, type PriceBase, type PricedLine } from "./package";

/** A line of a receipt whose expense was not cancelled. `day` and `shop` follow the expense. */
export type PriceRow = PricedLine & { id: string; expenseId: string; day: string; shop: string | null };

/** "Ostatnie miesiące": the range, the cheapest shop, the usual price and the trend look this far back. */
export const recentMonths = 6;
const recentDays = 183;
/** A trend needs this many purchases in one shop, and a change people would notice. */
export const trendMinPurchases = 3;
const trendThreshold = 0.05;

/** One purchase of the product (all its lines on one receipt together), at a comparable price. */
export type Purchase = { expenseId: string; day: string; shop: string | null; priceMinor: bigint };

export type MeasuredRow = PriceRow & LineMeasure & {
  /** The price of one package or piece, when the receipt gave their number. */
  packMinor: bigint | null;
  /** The price of a kilogram, litre or piece in the product's own base; `null`: not comparable with the others. */
  baseMinor: bigint | null;
};

export type ProductPrices = { base: PriceBase | null; rows: MeasuredRow[]; purchases: Purchase[] };

const divide = (amount: bigint, by: number) => (amount * 2n + BigInt(by)) / (BigInt(by) * 2n);

export function median(values: readonly bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle] + 1n) / 2n;
}

const recentFrom = (today: string) => addDays(today, -recentDays);

/**
 * The product's lines (oldest first) in one base, the one most of its recent receipts have. Prices in another base stay
 * in the list but are compared with nothing. "1 szt" from the till is a piece only as long as no line of the product
 * gives a size: next to "MASŁO 200G" a "MASŁO, 1 szt" is a package of unknown size.
 */
export function productPrices(input: readonly PriceRow[], today: string): ProductPrices {
  const measured = [...input].sort((a, b) => a.day.localeCompare(b.day)).map((row) => ({ ...row, ...measureLine(row) }));
  const sized = measured.some(({ total, plain }) => total && !plain);
  const rows = measured.map((row) => (sized && row.plain ? { ...row, total: null } : row));

  const from = recentFrom(today);
  const recent = rows.filter(({ day, total }) => total && day >= from);
  const counts = new Map<PriceBase, number>();
  for (const { total } of recent.length > 0 ? recent : rows) if (total) counts.set(total.base, (counts.get(total.base) ?? 0) + 1);
  const latest = rows.findLast(({ total }) => total)?.total?.base ?? null;
  const most = Math.max(0, ...counts.values());
  const base = latest && counts.get(latest) === most ? latest : [...counts].find(([, count]) => count === most)?.[0] ?? null;

  const byReceipt = new Map<string, { day: string; shop: string | null; amount: bigint; milli: number }>();
  for (const { expenseId, day, shop, total, amountMinor } of rows) {
    if (!total || total.base !== base) continue;
    const sum = byReceipt.get(expenseId) ?? { day, shop, amount: 0n, milli: 0 };
    byReceipt.set(expenseId, { ...sum, amount: sum.amount + amountMinor, milli: sum.milli + total.milli });
  }
  return {
    base,
    rows: rows.map((row) => ({
      ...row,
      packMinor: row.packs === null ? null : divide(row.amountMinor, row.packs),
      baseMinor: row.total && row.total.base === base ? pricePerBase(row.amountMinor, row.total.milli) : null,
    })),
    purchases: [...byReceipt].map(([expenseId, { day, shop, amount, milli }]) => ({ expenseId, day, shop, priceMinor: pricePerBase(amount, milli) })),
  };
}

export type PriceTrend = { shop: string; direction: "up" | "down"; percent: number };
export type PriceSummary = {
  base: PriceBase | null;
  last: MeasuredRow;
  /** Lowest, highest and usual (median) comparable price of the recent months, from at least two purchases. */
  range: { min: bigint; max: bigint; usual: bigint } | null;
  /** The shop with the lowest usual price, when at least two shops can be compared and differ. */
  cheapest: { shop: string; priceMinor: bigint } | null;
  trend: PriceTrend | null;
};

/** Each shop's usual (median) price in the recent months, cheapest first. */
export function shopPrices(purchases: readonly Purchase[], today: string) {
  const from = recentFrom(today);
  const shops = Map.groupBy(purchases.filter(({ day, shop }) => shop !== null && day >= from), ({ shop }) => shop!);
  return [...shops].map(([shop, list]) => ({ shop, priceMinor: median(list.map(({ priceMinor }) => priceMinor)), count: list.length }))
    .sort((a, b) => (a.priceMinor === b.priceMinor ? a.shop.localeCompare(b.shop, "pl") : a.priceMinor < b.priceMinor ? -1 : 1));
}

/**
 * "Podrożało": the last purchase against the median of the earlier ones, in the same shop, so a dearer shop is not
 * mistaken for a rise. At least three purchases and 5%; the percentage is rounded to 5, because it is no better known.
 */
export function priceTrend(purchases: readonly Purchase[], today: string): PriceTrend | null {
  const from = recentFrom(today);
  const last = purchases.at(-1);
  if (!last?.shop || last.day < from) return null;
  const same = purchases.filter(({ shop, day }) => shop === last.shop && day >= from);
  if (same.length < trendMinPurchases) return null;
  const change = Number(last.priceMinor) / Number(median(same.slice(0, -1).map(({ priceMinor }) => priceMinor))) - 1;
  if (!(Math.abs(change) >= trendThreshold)) return null;
  return { shop: last.shop, direction: change > 0 ? "up" : "down", percent: Math.round(Math.abs(change) * 20) * 5 };
}

export function summarize({ base, rows, purchases }: ProductPrices, today: string): PriceSummary | null {
  const last = rows.at(-1);
  if (!last) return null;
  const recent = purchases.filter(({ day }) => day >= recentFrom(today)).map(({ priceMinor }) => priceMinor);
  const shops = shopPrices(purchases, today);
  return {
    base, last,
    range: recent.length < 2 ? null : {
      min: recent.reduce((a, b) => (a < b ? a : b)), max: recent.reduce((a, b) => (a > b ? a : b)), usual: median(recent),
    },
    cheapest: shops.length >= 2 && shops[0].priceMinor < shops[1].priceMinor ? shops[0] : null,
    trend: priceTrend(purchases, today),
  };
}

/** The most common value; of equally common ones the latest. */
function usual(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const most = Math.max(...counts.values());
  return values.findLast((value) => counts.get(value) === most)!;
}

const milliOf: Partial<Record<IngredientUnit, { base: PriceBase; factor: number }>> = {
  kg: { base: "kg", factor: 1000 }, g: { base: "kg", factor: 1 }, l: { base: "l", factor: 1000 }, ml: { base: "l", factor: 1 },
};

/**
 * What an item of the shopping list will probably cost, from the recent months; `null` when it cannot be said (no
 * prices, "2 łyżki", apples by the piece but sold by weight). Packages are bought whole: 200 g of flour is a whole bag.
 */
export function estimateItem(prices: ProductPrices, item: { quantity: number | null; unit: IngredientUnit | null }, today: string): bigint | null {
  const from = recentFrom(today);
  const rows = prices.rows.filter(({ day }) => day >= from);
  if (rows.length === 0) return null;
  const metric = item.unit ? milliOf[item.unit] : undefined;
  const counted = item.unit === null || item.unit === "szt" || item.unit === "opak";
  if (!metric && !counted) return null;

  const comparable = rows.filter(({ baseMinor }) => baseMinor !== null);
  const perBase = comparable.length > 0 ? median(comparable.map(({ baseMinor }) => baseMinor!)) : null;
  const times = (price: bigint, milli: number) => (price * BigInt(Math.round(milli)) + 500n) / 1000n;
  const packed = comparable.filter(({ pack }) => pack);
  if (perBase !== null && packed.length * 2 >= comparable.length && packed.length > 0) {
    const pack = usual(packed.map((row) => row.pack!.milli));
    let packs = item.quantity ?? 1;
    if (metric) {
      if (metric.base !== prices.base) return null;
      packs = Math.ceil((packs * metric.factor) / pack - 1e-6);
    } else if (prices.base === "szt" && item.unit !== "opak" && item.quantity !== null) {
      packs = Math.ceil((packs * 1000) / pack - 1e-6);
    }
    return times(perBase, pack * Math.max(1, Math.ceil(packs)));
  }
  if (perBase !== null && prices.base !== "szt") {
    // Sold by weight: without an amount on the list, what is usually paid at once.
    if (metric) return metric.base === prices.base ? times(perBase, (item.quantity ?? 1) * metric.factor) : null;
    return item.quantity === null ? median(comparable.map(({ amountMinor }) => amountMinor)) : null;
  }
  const packs = rows.flatMap(({ packMinor }) => (packMinor === null ? [] : [packMinor]));
  if (metric) return null;
  // The receipts gave no count: what was paid at once, like for goods sold by weight.
  if (packs.length === 0) return item.quantity === null ? median(rows.map(({ amountMinor }) => amountMinor)) : null;
  return times(median(packs), Math.max(1, Math.ceil(item.quantity ?? 1)) * 1000);
}
