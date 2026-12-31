/**
 * "Co ugotować z tego, co mam": which of the household's recipes the pantry already covers, most urgent first.
 * Pure: no database, no UI. Names are compared with `matchKey`: the shopping list's normalization (`itemNameKey`:
 * case, spaces and diacritics ignored) plus common Polish inflection, so the recipe's "mąki" finds the pantry's
 * "mąka". Amounts are compared for the recipe's own servings by `compareNeeds` (`amounts.ts`): 10 g of flour does not cover
 * half a kilogram, and what cannot be compared is said to be so, never counted as enough.
 */
import { expiryStatus, type ExpiryStatus } from "../pantry/expiry";
import { compareNeeds, coverageOf, stockByProduct, type Comparison, type Need, type StockBatch } from "./amounts";
import { inflectionKey, matchKey } from "./match-key";
import { tidy } from "./merge";
import { baseUnit, toBase } from "./units";
import type { IngredientUnit } from "./vocabulary";

export type MatchIngredient = {
  id: string;
  name: string;
  /** The name to shop by ("dynia" for a recipe's "dyni"); `null` means `name`. */
  shoppingName: string | null;
  /** For the recipe's own servings; `null` ("do smaku") is covered by any stock. */
  quantity: number | null;
  unit: IngredientUnit | null;
  usuallyAtHome: boolean;
};

export type MatchRecipe = { id: string; title: string; ingredients: readonly MatchIngredient[] };

/** One pantry batch. */
export type MatchPantryBatch = StockBatch & { expiresOn: string | null };

export type UrgentExpiry = Extract<ExpiryStatus, "expired" | "soon" | "week">;

/**
 * A pantry product the recipe would use up, past its date or due within a week. `counted` is false when the recipe
 * lists it only as usually at home (butter, salt): shown on the card, but it does not lift the recipe in the ranking.
 */
export type ExpiringUse = { key: string; name: string; expiresOn: string; status: UrgentExpiry; counted: boolean };

export type LackingProduct = {
  key: string;
  /** `shoppingName ?? name` of the first ingredient with this key, as written. */
  name: string;
};
/** A product at home, but too little of it or nobody knows how much: the amount needed and what the pantry says to it. */
export type UncertainProduct = LackingProduct & { need: Need; comparison: Comparison<MatchPantryBatch> };

export type RecipeMatch<R extends MatchRecipe = MatchRecipe> = {
  recipe: R;
  /** Distinct products the recipe needs, without those usually at home. */
  needed: number;
  /** How many of `needed` there is enough of. */
  available: number;
  /** The rest of `needed`, in recipe order: not in stock, in stock but too little, and in stock without saying how much. */
  missing: LackingProduct[];
  short: UncertainProduct[];
  unknown: UncertainProduct[];
  /** Products in stock that this recipe uses (usually-at-home ones included), nearest date first. */
  expiring: ExpiringUse[];
};

export type PantryStock = { key: string; name: string; batches: MatchPantryBatch[]; nearestExpiry: string | null; status: ExpiryStatus };

const urgent = (status: ExpiryStatus): status is UrgentExpiry => status === "expired" || status === "soon" || status === "week";

/** The products in stock, keyed by name; the nearest date comes only from batches still in stock. */
export function pantryStock(batches: readonly MatchPantryBatch[], today: string): Map<string, PantryStock> {
  const stock = new Map<string, PantryStock>();
  for (const [key, product] of stockByProduct(batches)) {
    const inStock = product.batches.filter(({ quantity }) => quantity > 0);
    if (inStock.length === 0) continue;
    const nearestExpiry = inStock.reduce<string | null>((nearest, { expiresOn }) =>
      expiresOn !== null && (nearest === null || expiresOn < nearest) ? expiresOn : nearest, null);
    stock.set(key, { key, name: product.batches[0].name.trim(), batches: inStock, nearestExpiry, status: expiryStatus(nearestExpiry, today) });
  }
  return stock;
}

/** The comparison key of an ingredient: its shopping name when it has one. */
export const ingredientKey = (ingredient: Pick<MatchIngredient, "name" | "shoppingName">) =>
  matchKey(ingredient.shoppingName ?? ingredient.name);

/** Matches one recipe against the stock. Pure bookkeeping, no ranking or filtering. */
export function matchRecipe<R extends MatchRecipe>(recipe: R, stock: ReadonlyMap<string, PantryStock>): RecipeMatch<R> {
  /** By product, then by name and measure: a product listed twice needs both amounts at once, but cloves are not heads. */
  const products = new Map<string, Map<string, Need>>();
  const expiring = new Map<string, ExpiringUse>();

  for (const ingredient of recipe.ingredients) {
    const key = ingredientKey(ingredient);
    const product = stock.get(key);
    if (product && product.nearestExpiry !== null && urgent(product.status)) {
      const use = expiring.get(key);
      if (use) use.counted ||= !ingredient.usuallyAtHome;
      else expiring.set(key, { key, name: product.name, expiresOn: product.nearestExpiry, status: product.status, counted: !ingredient.usuallyAtHome });
    }
    if (ingredient.usuallyAtHome) continue;
    const needs = products.get(key) ?? new Map<string, Need>();
    products.set(key, needs);
    const { quantity, unit } = ingredient;
    const name = (ingredient.shoppingName ?? ingredient.name).trim();
    const base = baseUnit(unit);
    const amountKey = `${inflectionKey(name)}\u0000${base ?? ""}`;
    const same = needs.get(amountKey);
    // In the unit first written, so that a single "0,5 kg" is not turned into grams.
    if (!same) needs.set(amountKey, { name, quantity, unit });
    else if (quantity !== null) {
      needs.set(amountKey, same.quantity === null ? { ...same, quantity, unit }
        : { ...same, quantity: tidy(toBase(same.quantity, same.unit) + toBase(quantity, unit)), unit: base });
    }
  }

  let available = 0;
  const [missing, short, unknown]: [LackingProduct[], UncertainProduct[], UncertainProduct[]] = [[], [], []];
  for (const [key, byUnit] of products) {
    const needs = [...byUnit.values()];
    const name = needs[0].name;
    if (!stock.has(key)) {
      missing.push({ key, name });
      continue;
    }
    const answers = compareNeeds(needs, stock).map((comparison, index) => ({ comparison, need: needs[index], coverage: coverageOf(comparison) }));
    // Some of it is at home, so what an earlier amount used up makes the product short, not missing.
    const lacking = answers.find(({ coverage }) => coverage === "short" || coverage === "none") ?? answers.find(({ coverage }) => coverage === "unknown");
    if (!lacking) available += 1;
    else (lacking.coverage === "unknown" ? unknown : short).push({ key, name, need: lacking.need, comparison: lacking.comparison });
  }

  return {
    recipe,
    needed: products.size,
    available,
    missing,
    short,
    unknown,
    expiring: [...expiring.values()].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.name.localeCompare(b.name, "pl")),
  };
}

/** The date that ranks a recipe: the nearest among products it needs, not those usually at home. */
const rankingDate = (match: RecipeMatch) => match.expiring.find(({ counted }) => counted)?.expiresOn;

/**
 * Ranking: recipes that use a needed product with the nearest date (past dates first) go on top; then the larger
 * share of needed products there is enough of; then fewer products missing or too scarce; then the title.
 */
export function compareMatches(a: RecipeMatch, b: RecipeMatch): number {
  const aDate = rankingDate(a);
  const bDate = rankingDate(b);
  if (aDate !== bDate) {
    if (aDate === undefined) return 1;
    if (bDate === undefined) return -1;
    return aDate < bDate ? -1 : 1;
  }
  // available / needed, compared without division.
  const coverage = b.available * a.needed - a.available * b.needed;
  if (coverage !== 0) return coverage;
  return a.missing.length + a.short.length - b.missing.length - b.short.length
    || a.recipe.title.localeCompare(b.recipe.title, "pl")
    || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0);
}

export type PantryMatchOptions = {
  /** Only recipes using this product (any spelling of its name, usually-at-home ingredients included). */
  product?: string;
};

/**
 * The household's recipes that the pantry can (partly) cover, ranked by `compareMatches`.
 * A recipe is left out unless at least one needed product (not usually at home) is in stock, however little: a near-dated butter
 * alone does not make a recipe cookable.
 * `today` is the Warsaw calendar day (YYYY-MM-DD), as everywhere in Zapasy.
 */
export function matchRecipesToPantry<R extends MatchRecipe>(
  recipes: readonly R[], pantry: readonly MatchPantryBatch[], today: string, options: PantryMatchOptions = {},
): RecipeMatch<R>[] {
  const stock = pantryStock(pantry, today);
  const productKey = options.product?.trim() ? matchKey(options.product) : null;
  return recipes
    .filter((recipe) => productKey === null || recipe.ingredients.some((ingredient) => ingredientKey(ingredient) === productKey))
    .map((recipe) => matchRecipe(recipe, stock))
    .filter((match) => match.missing.length < match.needed)
    .sort(compareMatches);
}
