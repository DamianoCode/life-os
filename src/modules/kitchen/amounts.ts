/**
 * Does what is at home cover what a recipe needs? One need ("300 g ryżu") against the batches of that product
 * ("2 opak. po 500 g", "0,2 kg"), whatever units they are in. Pure: no database, no UI.
 *
 * - g and kg, ml and l, spoons and glasses (15, 5 and 250 ml): exact.
 * - A package or a piece of a known size counts by what it holds.
 * - Weight and volume meet only through `densityOf`, and the answer is then approximate.
 * - A number without a unit is a number of pieces ("3 jajka", "jajka 10 szt.").
 * - Anything else ("2 opak." of an unknown size, pieces against grams) cannot be compared, and the answer says so: it is
 *   never read as enough.
 */
import { densityOf } from "./density";
import { roundQuantity } from "./ingredients";
import { inflectionKey, matchKey } from "./match-key";
import { tidy } from "./merge";
import type { IngredientUnit } from "./vocabulary";
import type { PackageUnit } from "../pantry/vocabulary";

/** What one package holds; both or neither. */
export type PackageColumns = { packageQuantity: number | null; packageUnit: PackageUnit | null };
export type PackageSize = { quantity: number; unit: PackageUnit };
export type StockBatch = PackageColumns & { name: string; quantity: number; unit: IngredientUnit | null };
/** An ingredient by the name to shop by. No quantity: "do smaku". */
export type Need = { name: string; quantity: number | null; unit: IngredientUnit | null };

/** The products at home by `matchKey`; see `stockByProduct`. */
export type Stock<B extends StockBatch> = ReadonlyMap<string, { readonly batches: readonly B[] }>;

export type Comparison<B extends StockBatch = StockBatch> =
  | {
    /** `approximate` when any weight came from a volume, or the other way round. */
    kind: "exact" | "approximate";
    /** All that could be compared, and what is still missing (0: enough), both in the need's unit. */
    available: number;
    missing: number;
    /** What the need takes from each batch, in the batch's own unit: 300 g is 0,6 of "2 opak. po 500 g". */
    uses: { batch: B; quantity: number }[];
    /** Batches in stock left out of `available`, because nobody knows how much they hold. */
    uncompared: B[];
  }
  | {
    kind: "incomparable";
    /**
     * `no-amount`: the recipe does not say how much ("do smaku", a pinch), so any stock will do. `package-size`: it could
     * be compared if somebody said what one package holds. `units`: pieces against grams and the like.
     */
    reason: "no-amount" | "package-size" | "units";
    /** The batches in stock; empty only with `no-amount`. */
    uncompared: B[];
  };

/** `unknown`: there is some, but not certainly enough. */
export type Coverage = "enough" | "short" | "unknown" | "none";

export function coverageOf(comparison: Comparison<StockBatch>): Coverage {
  const more = comparison.uncompared.length > 0;
  if (comparison.kind === "incomparable") {
    if (comparison.reason !== "no-amount") return "unknown";
    return more ? "enough" : "none";
  }
  if (comparison.missing === 0) return "enough";
  if (more) return "unknown";
  return comparison.available > 0 ? "short" : "none";
}

export const countedInPackages = (unit: IngredientUnit | null) => unit === null || unit === "szt" || unit === "opak";
export const packageOf = ({ packageQuantity, packageUnit }: PackageColumns): PackageSize | null =>
  packageQuantity === null || packageUnit === null ? null : { quantity: packageQuantity, unit: packageUnit };

type Measure = "g" | "ml" | "szt" | "opak";
/** What one of the unit is. A pinch is not an amount. */
const measures: Record<IngredientUnit, readonly [Measure, number] | null> = {
  g: ["g", 1], kg: ["g", 1000], ml: ["ml", 1], l: ["ml", 1000], lyzeczka: ["ml", 5], lyzka: ["ml", 15], szklanka: ["ml", 250],
  szt: ["szt", 1], opak: ["opak", 1], szczypta: null,
};
const measureOf = (unit: IngredientUnit | null) => measures[unit ?? "szt"];

/** Groups batches by product, in the order given, which is also the order they are used in. */
export function stockByProduct<B extends StockBatch>(batches: readonly B[]): Map<string, { batches: B[] }> {
  const stock = new Map<string, { batches: B[] }>();
  for (const batch of batches) {
    const key = matchKey(batch.name);
    const product = stock.get(key);
    if (product) product.batches.push(batch);
    else stock.set(key, { batches: [batch] });
  }
  return stock;
}

/** How much of `measure` one unit of the batch is; `null` when nobody knows. */
function perUnit(batch: StockBatch, measure: Measure, name: string): { amount: number; approximate: boolean } | null {
  const size = packageOf(batch);
  const own = measureOf(batch.unit);
  const readings: (readonly [Measure, number])[] = [];
  if (size) {
    const [inside, factor] = measures[size.unit]!;
    // Whatever has a size is a package, also when it is counted in pieces ("2 szt. po 1 l").
    readings.push([inside, size.quantity * factor], ["opak", 1]);
  }
  if (own) readings.push(own);

  const same = readings.find(([kind]) => kind === measure);
  if (measure === "szt" || measure === "opak") {
    // "2 ząbki czosnku" are not two whole "czosnek": pieces are the same only under the same name.
    return same && inflectionKey(name) === inflectionKey(batch.name) ? { amount: same[1], approximate: false } : null;
  }
  if (same) return { amount: same[1], approximate: false };
  const other = readings.find(([kind]) => kind === (measure === "g" ? "ml" : "g"));
  const density = other && densityOf(name);
  if (!other || !density) return null;
  return { amount: measure === "g" ? other[1] * density : other[1] / density, approximate: true };
}

/** An approximate amount without decimals that would pretend to know: quarters of a spoon or a glass, whole ones from ten up. */
function roughly(quantity: number, unit: IngredientUnit | null): number {
  if (quantity >= 10) return Math.round(quantity);
  return measureOf(unit)?.[0] === "ml" && unit !== "ml" && unit !== "l" ? Math.max(0.25, Math.round(quantity * 4) / 4) : roundQuantity(quantity, unit);
}

/** The size of a package would help: the batch only says how many there are. */
const sizeMissing = (batch: StockBatch, measure: Measure) => packageOf(batch) === null
  && (measure === "szt" ? batch.unit === "opak" : measure !== "opak" && countedInPackages(batch.unit));

/** Whether an amount in `unit` could be compared with this batch if somebody said what one package holds. */
export function sizeWouldHelp(batch: StockBatch, unit: IngredientUnit | null): boolean {
  const measure = measureOf(unit);
  return measure !== null && sizeMissing(batch, measure[0]);
}

/** Whether amounts in this unit can be taken away at all: a pinch cannot. */
export const isMeasured = (unit: IngredientUnit | null) => measureOf(unit) !== null;

/** Compares needs with the stock, in order. Stock taken by one need is not there for the next one. */
export function compareNeeds<B extends StockBatch>(needs: readonly Need[], stock: Stock<B>): Comparison<B>[] {
  const left = new Map<B, number>();
  const leftOf = (batch: B) => left.get(batch) ?? batch.quantity;

  return needs.map(({ name, quantity, unit }): Comparison<B> => {
    const inStock = (stock.get(matchKey(name))?.batches ?? []).filter((batch) => leftOf(batch) > 0);
    const size = measureOf(unit);
    if (quantity === null || size === null) return { kind: "incomparable", reason: "no-amount", uncompared: inStock };
    const [measure, factor] = size;

    const counted: { batch: B; per: number }[] = [];
    const uncompared: B[] = [];
    let approximate = false;
    for (const batch of inStock) {
      const per = perUnit(batch, measure, name);
      if (!per) {
        uncompared.push(batch);
        continue;
      }
      counted.push({ batch, per: per.amount });
      approximate ||= per.approximate;
    }
    if (counted.length === 0 && uncompared.length > 0) {
      return { kind: "incomparable", reason: uncompared.some((batch) => sizeMissing(batch, measure)) ? "package-size" : "units", uncompared };
    }

    const needed = quantity * factor;
    const available = counted.reduce((sum, { batch, per }) => sum + leftOf(batch) * per, 0);
    // A third of a package is stored as 0.333: a gap smaller than that rounding is not a gap.
    const rounding = counted.reduce((sum, { batch, per }) => sum + (packageOf(batch) ? per * 0.0005 : 0), 0);
    const missing = needed - available <= rounding ? 0 : needed - available;

    const uses: { batch: B; quantity: number }[] = [];
    let rest = needed;
    for (const { batch, per } of counted) {
      if (rest <= 0) break;
      const has = leftOf(batch);
      const taken = Math.min(has, rest / per);
      left.set(batch, taken === has ? 0 : has - taken);
      rest = taken === has ? rest - has * per : 0;
      uses.push({ batch, quantity: tidy(taken) });
    }

    const shown = (amount: number) => approximate && amount > 0 ? roughly(amount / factor, unit) : tidy(amount / factor);
    const has = shown(available);
    // Rounded up to the whole need, "ok. 2 z 2" would sound like enough.
    const short = missing > 0 && has >= quantity ? roundQuantity(available / factor, unit) : has;
    return { kind: approximate ? "approximate" : "exact", available: short, missing: shown(missing), uses, uncompared };
  });
}
