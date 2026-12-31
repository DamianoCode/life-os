import { coverageOf, type Comparison, type Coverage, type Need, type Stock, type StockBatch } from "../../modules/kitchen/amounts";
import { formatQuantity } from "../../modules/kitchen/ingredients";
import { matchKey } from "../../modules/kitchen/match-key";
import { stockText } from "../_pantry/pantry-text";

/** The batch as pages hand it to the browser: only what comparing and naming it needs. */
export const stockBatch = ({ name, quantity, unit, packageQuantity, packageUnit }: StockBatch): StockBatch =>
  ({ name, quantity, unit, packageQuantity, packageUnit });

/** The pantry's batches of a recipe's products, so the page carries no others. */
export function stockOf(ingredients: readonly { name: string; shoppingName: string | null }[], batches: readonly StockBatch[]): StockBatch[] {
  const keys = new Set(ingredients.map(({ name, shoppingName }) => matchKey(shoppingName ?? name)));
  return batches.filter(({ name, quantity }) => quantity > 0 && keys.has(matchKey(name))).map(stockBatch);
}

export const needOf = ({ name, shoppingName, quantity, unit }: { name: string; shoppingName?: string | null } & Omit<Need, "name">): Need =>
  ({ name: shoppingName ?? name, quantity, unit });

/** "200 g z 500 g", "ok. 1¼ szkl. z 2 szkl."; `null` when nothing could be compared. */
export function partText(need: Need, comparison: Comparison): string | null {
  if (comparison.kind === "incomparable" || comparison.available === 0) return null;
  const about = comparison.kind === "approximate" ? "ok. " : "";
  return `${about}${formatQuantity(comparison.available, need.unit)} z ${formatQuantity(need.quantity, need.unit)}`;
}

/** What is at home but does not say how much: "2 opak., nie wiadomo, ile w środku", "3 szt., nie wiadomo, czy wystarczy". */
export function unknownText(comparison: Comparison): string {
  const why = comparison.kind === "incomparable" && comparison.reason === "package-size" ? "nie wiadomo, ile w środku" : "nie wiadomo, czy wystarczy";
  return `${stockText(comparison.uncompared)}, ${why}`;
}

/**
 * The quiet line under an ingredient: what is at home for the amount shown. `askSize`: saying what one package holds in
 * Zapasy would answer it.
 */
export function stockLine(need: Need, comparison: Comparison, stock: Stock<StockBatch>): { coverage: Coverage; text: string; askSize: boolean } {
  const coverage = coverageOf(comparison);
  const line = (text: string, askSize = false) => ({ coverage, text, askSize });
  // A product listed twice: the first line may take all there is.
  if (coverage === "none") return line(stock.has(matchKey(need.name)) ? "zapas idzie na wcześniejszy składnik" : "brak w zapasach");
  if (coverage === "enough") {
    const home = `w domu ${stockText(stock.get(matchKey(need.name))?.batches ?? [])}`;
    return line(comparison.kind === "approximate" ? `${home}, ok. ${formatQuantity(comparison.available, need.unit)}` : home);
  }
  const part = partText(need, comparison);
  if (coverage === "short") return line(`masz ${part}`);
  const askSize = comparison.kind === "incomparable" && comparison.reason === "package-size";
  return line(part ? `masz ${part} i ${unknownText(comparison)}` : `w domu ${unknownText(comparison)}`, askSize);
}
