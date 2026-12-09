/**
 * "Co ugotować z tego, co mam": which of the household's recipes the pantry already covers, most urgent first.
 * Pure: no database, no UI. Names are compared with `matchKey`: the shopping list's normalization (`itemNameKey`:
 * case, spaces and diacritics ignored) plus common Polish inflection, so the recipe's "mąki" finds the pantry's
 * "mąka". Units and quantities are NOT compared: a product is "in stock" when its batches add up to more than zero,
 * so "2 łyżki masła" matches "masło 200 g".
 */
import { expiryStatus, type ExpiryStatus } from "../pantry/expiry";
import { matchKey } from "./match-key";
import { tidy } from "./merge";

export type MatchIngredient = {
  id: string;
  name: string;
  /** The name to shop by ("dynia" for a recipe's "dyni"); `null` means `name`. */
  shoppingName: string | null;
  usuallyAtHome: boolean;
};

export type MatchRecipe = { id: string; title: string; ingredients: readonly MatchIngredient[] };

/** One pantry batch; batches with the same name add up whatever their unit. */
export type MatchPantryBatch = { name: string; quantity: number; expiresOn: string | null };

export type UrgentExpiry = Extract<ExpiryStatus, "expired" | "soon" | "week">;

/**
 * A pantry product the recipe would use up, past its date or due within a week. `counted` is false when the recipe
 * lists it only as usually at home (butter, salt): shown on the card, but it does not lift the recipe in the ranking.
 */
export type ExpiringUse = { key: string; name: string; expiresOn: string; status: UrgentExpiry; counted: boolean };

export type MissingIngredient = {
  key: string;
  /** `shoppingName ?? name` of the first ingredient with this key, as written. */
  name: string;
  /** Every ingredient row of the recipe for this product (a recipe may list a product twice). */
  ingredientIds: string[];
};

export type RecipeMatch<R extends MatchRecipe = MatchRecipe> = {
  recipe: R;
  /** Distinct products the recipe needs, without those usually at home. */
  needed: number;
  /** How many of `needed` are in stock. */
  available: number;
  /** The products of `needed` that are not in stock, in recipe order. */
  missing: MissingIngredient[];
  /** Products in stock that this recipe uses (usually-at-home ones included), nearest date first. */
  expiring: ExpiringUse[];
};

export type PantryStock = { key: string; name: string; nearestExpiry: string | null; status: ExpiryStatus };

const urgent = (status: ExpiryStatus): status is UrgentExpiry => status === "expired" || status === "soon" || status === "week";

/** The products in stock (total > 0), keyed by name; the nearest date comes only from batches still in stock. */
export function pantryStock(batches: readonly MatchPantryBatch[], today: string): Map<string, PantryStock> {
  const groups = new Map<string, { name: string; total: number; nearestExpiry: string | null }>();
  for (const batch of batches) {
    const key = matchKey(batch.name);
    const group = groups.get(key) ?? { name: batch.name.trim(), total: 0, nearestExpiry: null };
    groups.set(key, group);
    group.total = tidy(group.total + batch.quantity);
    if (batch.quantity > 0 && batch.expiresOn !== null && (group.nearestExpiry === null || batch.expiresOn < group.nearestExpiry)) {
      group.nearestExpiry = batch.expiresOn;
    }
  }
  const stock = new Map<string, PantryStock>();
  for (const [key, { name, total, nearestExpiry }] of groups) {
    if (total > 0) stock.set(key, { key, name, nearestExpiry, status: expiryStatus(nearestExpiry, today) });
  }
  return stock;
}

/** The comparison key of an ingredient: its shopping name when it has one. */
export const ingredientKey = (ingredient: Pick<MatchIngredient, "name" | "shoppingName">) =>
  matchKey(ingredient.shoppingName ?? ingredient.name);

/** Matches one recipe against the stock. Pure bookkeeping, no ranking or filtering. */
export function matchRecipe<R extends MatchRecipe>(recipe: R, stock: ReadonlyMap<string, PantryStock>): RecipeMatch<R> {
  const counted = new Set<string>();
  const missing = new Map<string, MissingIngredient>();
  const expiring = new Map<string, ExpiringUse>();
  let available = 0;

  for (const ingredient of recipe.ingredients) {
    const key = ingredientKey(ingredient);
    const product = stock.get(key);
    if (product && product.nearestExpiry !== null && urgent(product.status)) {
      const use = expiring.get(key);
      if (use) use.counted ||= !ingredient.usuallyAtHome;
      else expiring.set(key, { key, name: product.name, expiresOn: product.nearestExpiry, status: product.status, counted: !ingredient.usuallyAtHome });
    }
    if (ingredient.usuallyAtHome) continue;
    const gap = missing.get(key);
    if (gap) {
      gap.ingredientIds.push(ingredient.id);
      continue;
    }
    if (counted.has(key)) continue;
    counted.add(key);
    if (product) available += 1;
    else missing.set(key, { key, name: (ingredient.shoppingName ?? ingredient.name).trim(), ingredientIds: [ingredient.id] });
  }

  return {
    recipe,
    needed: counted.size,
    available,
    missing: [...missing.values()],
    expiring: [...expiring.values()].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.name.localeCompare(b.name, "pl")),
  };
}

/** The date that ranks a recipe: the nearest among products it needs, not those usually at home. */
const rankingDate = (match: RecipeMatch) => match.expiring.find(({ counted }) => counted)?.expiresOn;

/**
 * Ranking: recipes that use a needed product with the nearest date (past dates first) go on top; then the larger
 * share of needed products in stock; then fewer missing products; then the title.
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
  return a.missing.length - b.missing.length
    || a.recipe.title.localeCompare(b.recipe.title, "pl")
    || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0);
}

export type PantryMatchOptions = {
  /** Only recipes using this product (any spelling of its name, usually-at-home ingredients included). */
  product?: string;
};

/**
 * The household's recipes that the pantry can (partly) cover, ranked by `compareMatches`.
 * A recipe is left out unless at least one needed product (not usually at home) is in stock: a near-dated butter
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
    .filter((match) => match.available > 0)
    .sort(compareMatches);
}
