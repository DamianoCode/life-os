import { householdTimeZone, todayInWarsaw } from "../../lib/warsaw-date";
import { packageOf, type PackageColumns } from "../../modules/kitchen/amounts";
import { formatQuantity } from "../../modules/kitchen/ingredients";
import type { IngredientUnit } from "../../modules/kitchen/vocabulary";
import type { CookingBatch, CookingRow, Use } from "../../modules/cooking/plan";
import { amountText, dayText, readableAmount, stockText } from "../_pantry/pantry-text";

const batchAmount = (quantity: number, unit: IngredientUnit | null, columns: PackageColumns) =>
  packageOf(columns) ? amountText(quantity, unit, columns) : readableAmount(quantity, unit);

/** "z 2 opak. po 500 g (termin 3 stycznia), zostanie 1,4 opak." */
function fromBatch({ batch, before, left }: Use, today: string, about: string): string {
  const date = batch.expiresOn ? ` (termin ${dayText(batch.expiresOn, today)})` : "";
  return `z ${batchAmount(before, batch.unit, batch)}${date}, ${left > 0 ? `zostanie ${about}${readableAmount(left, batch.unit)}` : "nic nie zostanie"}`;
}

/** What goes in one row, one line per batch: "300 g z 2 opak. po 500 g, zostanie 1,4 opak.". */
export function takenLines({ uses, taken, unit, approximate }: CookingRow, today: string): string[] {
  const about = approximate ? "ok. " : "";
  if (uses.length === 1) return [`${about}${formatQuantity(taken, unit)} ${fromBatch(uses[0], today, about)}`];
  return uses.map((use) => `${about}${readableAmount(use.quantity, use.batch.unit)} ${fromBatch(use, today, about)}`);
}

/** Why nothing goes, or what is at home while the row is left out. */
export function restText({ kind, include, stock, uses, missing, unclear, askSizes }: CookingRow): string | null {
  if (stock.length === 0) return "brak w zapasach";
  const home = `w domu ${stockText(stock)}`;
  if (kind === "info") return `${home}, tego nie da się odjąć`;
  if (kind === "manual" && !include) return `${home}, ${askSizes.length > 0 ? "nie wiadomo, ile w środku" : "wpisz, ile zeszło"}`;
  if (unclear) return `${home}, wpisz, ile zeszło, albo odznacz`;
  if (!include) return `${home}, nic nie zejdzie`;
  if (uses.length > 0) return null;
  return missing > 0 ? "zapas idzie na wcześniejszy składnik" : "za mała ilość, żeby ją odjąć";
}

/** "0,6 opak. po 500 g": what one batch gave. */
export const takenText = (item: PackageColumns & Pick<CookingBatch, "quantity" | "unit">) => batchAmount(item.quantity, item.unit, item);

/** "31 grudnia", in the household's time zone. */
export const cookedDay = (at: Date, today = todayInWarsaw()) => dayText(todayInWarsaw(at), today);
const time = new Intl.DateTimeFormat("pl-PL", { hour: "numeric", minute: "2-digit", timeZone: householdTimeZone });
export const cookedTime = (at: Date) => time.format(at);
