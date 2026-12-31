import { parseIsoDay } from "../../lib/iso-day";
import { packageOf, type PackageColumns, type PackageSize, type StockBatch } from "../../modules/kitchen/amounts";
import { formatQuantity } from "../../modules/kitchen/ingredients";
import { tidy } from "../../modules/kitchen/merge";
import { baseUnit, readable, toBase } from "../../modules/kitchen/units";
import type { IngredientUnit } from "../../modules/kitchen/vocabulary";
import { daysUntil, type ExpiryStatus } from "../../modules/pantry/expiry";
import type { PantryBatch, PantryProduct } from "../../modules/pantry/group";
import { samePackage } from "../../modules/pantry/package";
import type { PantryLocation } from "../../modules/pantry/vocabulary";
import { plural } from "../_recipes/recipe-text";

/** Where things live at home, in the order the screen lists them. */
export const pantryLocationLabels: Record<PantryLocation, string> = {
  lodowka: "Lodówka",
  zamrazarka: "Zamrażarka",
  szafka: "Szafka",
  inne: "Inne",
};

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const fullDayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "12 grudnia"; the year only when it is not this year. */
export function dayText(day: string, today: string): string {
  return (day.slice(0, 4) === today.slice(0, 4) ? dayFormat : fullDayFormat).format(parseIsoDay(day));
}

const days = (count: number) => `${count} ${plural(count, "dzień", "dni", "dni")}`;

/** How close a date is, in words: "po terminie 2 dni", "dziś", "jutro", "za 5 dni". */
export function expiryPhrase(expiresOn: string, today: string): string {
  const left = daysUntil(expiresOn, today);
  if (left < 0) return `po terminie ${days(-left)}`;
  if (left === 0) return "dziś";
  if (left === 1) return "jutro";
  return `za ${days(left)}`;
}

/** The short hint on a product row: words when the date is near, the date itself when it is far. */
export function expiryHint(expiresOn: string | null, status: ExpiryStatus, today: string): string | null {
  if (expiresOn === null) return null;
  if (status === "ok") return `do ${dayText(expiresOn, today)}`;
  return expiryPhrase(expiresOn, today);
}

/** Tone of an expiry: expired is an error, three days is ochre attention, a week is calm. */
export function expiryTone(status: ExpiryStatus): "danger" | "warn" | "calm" | undefined {
  if (status === "expired") return "danger";
  if (status === "soon") return "warn";
  if (status === "week") return "calm";
  return undefined;
}

/** Products in stock that are past their date or due within a week, nearest date first ("Termin się kończy"). */
export function expiringProducts<T extends PantryBatch>(products: readonly PantryProduct<T>[]): PantryProduct<T>[] {
  return products.filter(({ total, status }) => total > 0 && (status === "expired" || status === "soon" || status === "week"))
    .sort((a, b) => (a.nearestExpiry ?? "").localeCompare(b.nearestExpiry ?? "") || a.name.localeCompare(b.name, "pl"));
}

export const packageText = ({ quantity, unit }: PackageSize) => `po ${formatQuantity(quantity, unit)}`;

/** "2 opak. po 500 g", or without the size when it is not known. */
export function amountText(quantity: number, unit: IngredientUnit | null, columns: PackageColumns): string {
  const size = packageOf(columns);
  return [formatQuantity(quantity, unit), size && packageText(size)].filter(Boolean).join(" ");
}

/** Batches of one unit together: "3 opak. po 500 g", and "3 opak." when they are of different sizes. */
function batchesText(batches: readonly StockBatch[], unit: IngredientUnit | null): string {
  const total = tidy(batches.reduce((sum, { quantity }) => sum + quantity, 0));
  const inStock = batches.filter(({ quantity }) => quantity > 0);
  const [first] = inStock;
  return first && inStock.every((batch) => samePackage(batch, first)) ? amountText(total, unit, first) : formatQuantity(total, unit);
}

export const productAmount = ({ batches, unit }: Pick<PantryProduct, "batches" | "unit">) => batchesText(batches, unit);

/**
 * What the packages hold altogether: "1 kg" for two of 500 g. `null` for a single whole package, which says it itself, and
 * when any size is not known or they do not add up (grams and litres).
 */
export function productContents({ batches }: Pick<PantryProduct, "batches">): string | null {
  const inStock = batches.filter(({ quantity }) => quantity > 0);
  const sizes = inStock.map(packageOf);
  const bases = new Set(sizes.map((size) => size && baseUnit(size.unit)));
  const [base] = bases;
  if (!base || bases.size > 1 || (inStock.length === 1 && inStock[0].quantity === 1)) return null;
  const total = inStock.reduce((sum, { quantity }, index) => sum + quantity * toBase(sizes[index]!.quantity, sizes[index]!.unit), 0);
  return readableAmount(tidy(total), base);
}

/** "1 kg" for 1000 g. */
export function readableAmount(quantity: number, unit: IngredientUnit | null): string {
  const amount = readable(quantity, unit);
  return formatQuantity(amount.quantity, amount.unit);
}

/** Everything at home of one product: "2 opak. po 500 g, 300 g". Batches of the same unit and package size together. */
export function stockText(batches: readonly StockBatch[]): string {
  const groups: StockBatch[] = [];
  for (const batch of batches) {
    if (batch.quantity <= 0) continue;
    const unit = baseUnit(batch.unit);
    const quantity = toBase(batch.quantity, batch.unit);
    const same = groups.find((group) => group.unit === unit && samePackage(group, batch));
    if (same) same.quantity = tidy(same.quantity + quantity);
    else groups.push({ ...batch, unit, quantity });
  }
  return groups.map((group) => packageOf(group) ? amountText(group.quantity, group.unit, group) : readableAmount(group.quantity, group.unit)).join(", ");
}

/** The amount that expires first: every in-stock batch sharing the product's nearest date. */
export const expiringAmount = ({ batches, unit, nearestExpiry }: PantryProduct) =>
  batchesText(batches.filter((batch) => batch.quantity > 0 && batch.expiresOn === nearestExpiry), unit);

export const productCount = (count: number) => `${count} ${plural(count, "produkt", "produkty", "produktów")}`;
export const batchCount = (count: number) => `${count} ${plural(count, "partia", "partie", "partii")}`;

/** A quantity for an input: "0,5", never "0.5". */
export const quantityField = (quantity: number) => String(quantity).replace(".", ",");

/** A safe DOM id token for a product key (which holds spaces and a NUL separator): FNV-1a in base 36. */
export function productDomId(key: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `pantry-product-${(hash >>> 0).toString(36)}`;
}
