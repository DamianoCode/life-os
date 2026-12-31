/**
 * "Ugotowane": what cooking a dish takes from which batch, and how to give it back. The sheet shows this plan and the server
 * computes the same one again from what is stored. Pure: no database, no UI.
 */
import {
  compareNeeds, countedInPackages, coverageOf, isMeasured, packageOf, sizeWouldHelp, stockByProduct,
  type Comparison, type PackageColumns, type PackageSize, type StockBatch,
} from "../kitchen/amounts";
import { scaleIngredients } from "../kitchen/ingredients";
import { matchKey } from "../kitchen/match-key";
import { itemKey, tidy } from "../kitchen/merge";
import type { IngredientUnit } from "../kitchen/vocabulary";
import { planPantryAdd, type PantryAddPlan } from "../pantry/add";
import { settleBatches } from "../pantry/consumption";
import { sortBatchesFefo, type PantryBatch } from "../pantry/group";
import { samePackage } from "../pantry/package";

export type CookingIngredient = {
  id: string;
  name: string;
  shoppingName: string | null;
  quantity: number | null;
  unit: IngredientUnit | null;
  usuallyAtHome: boolean;
};
export type CookingBatch = StockBatch & { id: string; expiresOn: string | null };
export type Amount = { quantity: number; unit: IngredientUnit | null };
/** What the person changed in a row; anything left out follows the plan. The amount says its unit, because a row may change from packages to grams. */
export type RowChoice = { include?: boolean; amount?: Amount | null };

export type Use<B extends CookingBatch = CookingBatch> = { batch: B; quantity: number; before: number; left: number };

export type CookingRow<B extends CookingBatch = CookingBatch> = {
  id: string;
  name: string;
  usuallyAtHome: boolean;
  /**
   * `measured`: the recipe's amount can be compared with the stock. `manual`: it cannot (packages of an unknown size, pieces
   * against grams, "do smaku"), so a person says how much, in a batch's unit. `info`: nothing to take from.
   */
  kind: "measured" | "manual" | "info";
  include: boolean;
  /** How much the dish uses; `null` until somebody says, only in a `manual` row. */
  amount: number | null;
  unit: IngredientUnit | null;
  /** Batches at home of this product, before anything is taken. */
  stock: B[];
  /** What goes, batch by batch; empty in a row that is left out. */
  uses: Use<B>[];
  /** Together, in `unit`; and what was not there. */
  taken: number;
  missing: number;
  approximate: boolean;
  /** Batches whose package size would let the amount be counted: the ones already answered and the next to ask about. */
  askSizes: B[];
  /** Ticked, but nobody said how much. */
  unclear: boolean;
};

export type CookingPlan<B extends CookingBatch = CookingBatch> = {
  rows: CookingRow<B>[];
  /** Per batch, everything all rows take from it. */
  taken: { batch: B; quantity: number; left: number }[];
};

/** Thirds of a package are stored as 0.333, so what is left after three of them is not a package any more. */
const packageDust = 0.002;

/**
 * `batches` in the order they are to be used (FEFO). Rows take in the recipe's order: what one took is not there for the
 * next, and a row that is left out takes nothing from anybody. `sizes` fill in batches whose package size is not known.
 */
export function planCooking<B extends CookingBatch>({ ingredients, recipeServings, servings, batches, choices = new Map(), sizes = new Map() }: {
  ingredients: readonly CookingIngredient[];
  recipeServings: number;
  servings: number;
  batches: readonly B[];
  choices?: ReadonlyMap<string, RowChoice>;
  sizes?: ReadonlyMap<string, PackageSize>;
}): CookingPlan<B> {
  const inStock = batches.filter(({ quantity }) => quantity > 0);
  const sized = inStock.map((batch) => {
    const size = sizes.get(batch.id);
    return size && packageOf(batch) === null && countedInPackages(batch.unit) ? { ...batch, packageQuantity: size.quantity, packageUnit: size.unit } : batch;
  });
  const before = stockByProduct(inStock);
  const stock = stockByProduct(sized);
  const asked = new Set<string>();

  const drafts = scaleIngredients(ingredients, recipeServings, servings).map((item) => {
    const name = item.shoppingName ?? item.name;
    const product = stock.get(matchKey(name))?.batches ?? [];
    const need = { name, quantity: item.quantity, unit: item.unit };
    const [alone] = compareNeeds([need], stock);
    const open = product.find((batch) => isMeasured(batch.unit));
    const kind = !open ? "info" : alone.kind === "incomparable" ? "manual" : "measured";

    // Answered questions stay on the screen, so what was typed can be corrected.
    const [unsized] = compareNeeds([need], before);
    const questions = item.quantity === null ? [] : unsized.uncompared.filter((batch) => sizeWouldHelp(batch, item.unit) && !asked.has(batch.id));
    const next = coverageOf(alone) === "unknown" ? questions.find(({ id }) => !sizes.has(id)) : undefined;
    const askSizes = questions.filter((batch) => sizes.has(batch.id) || batch === next);
    for (const { id } of askSizes) asked.add(id);

    const choice = choices.get(item.id) ?? {};
    const suggested = kind === "measured" ? { quantity: item.quantity, unit: item.unit } : { quantity: null, unit: open?.unit ?? null };
    const amount = choice.amount ?? suggested;
    const include = kind !== "info" && (choice.include ?? (kind === "measured" && !item.usuallyAtHome));
    return {
      id: item.id, name: item.name, usuallyAtHome: item.usuallyAtHome, kind, include, amount: amount.quantity, unit: amount.unit, stock: product, askSizes,
      // In the pantry's own unit the pantry's own name counts: "2 ząbki czosnku" is not a unit of "czosnek", "1 szt." is.
      need: { ...amount, name: kind === "measured" && amount.unit === item.unit ? name : open?.name ?? name },
    } as const;
  });

  const included = drafts.filter(({ include, amount }) => include && amount !== null);
  const comparisons = new Map<string, Comparison<B>>(compareNeeds(included.map(({ need }) => need), stock).map((comparison, index) => [included[index].id, comparison]));

  const left = new Map<B, number>();
  const rows = drafts.map(({ need: _, ...draft }): CookingRow<B> => {
    const comparison = comparisons.get(draft.id);
    if (!comparison || comparison.kind === "incomparable") {
      // Compared at first, but an earlier row took all that could be counted: nothing certain is left for this one.
      return { ...draft, uses: [], taken: 0, missing: comparison ? draft.amount ?? 0 : 0, approximate: false, unclear: draft.include && draft.amount === null };
    }
    const uses: Use<B>[] = [];
    for (const { batch, quantity } of comparison.uses) {
      const had = left.get(batch) ?? batch.quantity;
      const rest = tidy(had - quantity);
      const after = rest <= (countedInPackages(batch.unit) ? packageDust : 0) ? 0 : rest;
      // Less than the pantry can write down (0,3 g of a kilogram).
      if (after === had) continue;
      left.set(batch, after);
      uses.push({ batch, quantity: tidy(had - after), before: had, left: after });
    }
    return {
      ...draft, uses, missing: comparison.missing, approximate: comparison.kind === "approximate", unclear: false,
      taken: comparison.missing > 0 ? comparison.available : draft.amount ?? 0,
    };
  });

  return {
    rows,
    taken: sized.flatMap((batch) => {
      const rest = left.get(batch);
      return rest === undefined ? [] : [{ batch, quantity: tidy(batch.quantity - rest), left: rest }];
    }),
  };
}

/** What to store for `taken`, over every batch of the household: the pantry's "−" empties a product in the same way. */
export function planPantryUse(batches: readonly PantryBatch[], taken: CookingPlan["taken"]): ReturnType<typeof settleBatches> {
  const after = new Map(taken.map(({ batch, left }) => [batch.id, left]));
  const products = Map.groupBy(sortBatchesFefo(batches), ({ name, unit }) => itemKey(name, unit));
  const plans = [...products.values()].filter((product) => product.some(({ id }) => after.has(id))).map((product) => settleBatches(product, after));
  return { updates: plans.flatMap(({ updates }) => updates), deletes: plans.flatMap(({ deletes }) => deletes) };
}

/** What was taken from one batch, as it is remembered. */
export type TakenBatch = PackageColumns & Pick<PantryBatch, "name" | "quantity" | "unit" | "location" | "expiresOn"> & { batchId: string };

/**
 * Gives back exactly what was taken, on top of whatever is there now. The amount returns to its batch while that is still the
 * same stock (date and package size). An emptied row may hold a new purchase by now, so otherwise it goes where newly
 * added stock would: to a batch just like it, to the row kept for an empty product, or to a new one.
 */
export function planUndo(existing: readonly PantryBatch[], taken: readonly TakenBatch[]): PantryAddPlan {
  const batches = existing.map((batch) => ({ ...batch }));
  const returned = new Map<string, number>();
  const others: TakenBatch[] = [];
  for (const item of taken) {
    const batch = batches.find(({ id }) => id === item.batchId);
    if (!batch || batch.quantity <= 0 || batch.expiresOn !== item.expiresOn || !samePackage(batch, item)) {
      others.push(item);
      continue;
    }
    batch.quantity = tidy(batch.quantity + item.quantity);
    returned.set(batch.id, batch.quantity);
  }
  const plan = planPantryAdd(batches, others.map(({ batchId: _, ...item }) => item));
  for (const { id } of plan.updates) returned.delete(id);
  return { inserts: plan.inserts, updates: [...[...returned].map(([id, quantity]) => ({ id, quantity })), ...plan.updates] };
}
