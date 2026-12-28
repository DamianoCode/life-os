import { parseIsoDay } from "../../lib/iso-day";
import { formatQuantity } from "../../modules/kitchen/ingredients";
import { daysUntil, type ExpiryStatus } from "../../modules/pantry/expiry";
import type { PantryBatch, PantryProduct } from "../../modules/pantry/group";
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

/** The amount that expires first: every in-stock batch sharing the product's nearest date. */
export function expiringAmount(product: PantryProduct): string {
  const amount = product.batches.filter((batch) => batch.quantity > 0 && batch.expiresOn === product.nearestExpiry)
    .reduce((sum, batch) => sum + batch.quantity, 0);
  return formatQuantity(Math.round(amount * 1000) / 1000, product.unit);
}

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
