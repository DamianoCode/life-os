/**
 * Dishes proposed for the week's empty lunches and dinners, from the household's own recipes. Pure and without AI: the
 * same input gives the same proposals, so nothing is stored but what people did not want.
 *
 * Products are compared as in "Z tego, co mam" (`pantry-match.ts`), with their amounts for the recipe's own servings.
 */
import { addDays } from "../../lib/iso-day";
import { ingredientKey, matchRecipe, pantryStock, type MatchPantryBatch, type MatchRecipe, type RecipeMatch } from "../kitchen/pantry-match";
import { itemNameKey } from "../kitchen/merge";
import type { MealSlot } from "../meal-plan/vocabulary";

export const proposedSlots = ["obiad", "kolacja"] as const satisfies readonly MealSlot[];
export type ProposedSlot = (typeof proposedSlots)[number];

/** No dish comes back within this many days before the week. */
export const repeatFreeDays = 14;
/** On a busy evening only what is ready in this time. */
export const quickMinutes = 30;
/** A product going off this soon after the week is still worth using up in it. */
const expiryMarginDays = 3;

export type ProposableRecipe = MatchRecipe & { servings: number; prepMinutes: number | null };
export type PlannedDish = { day: string; slot: MealSlot; recipeId: string | null; title: string };
/** Where a recipe has been planned so far; `lastDay` is the last such day. */
export type RecipeUse = { recipeId: string; slot: MealSlot; lastDay: string };
export type Rejection = { day: string; slot: MealSlot; recipeId: string; closed: boolean; at: Date };

export type Reason =
  /** Uses up products that go off, nearest first. */
  | { kind: "expiring"; products: { name: string; until: string }[] }
  | { kind: "stock"; available: number; needed: number }
  | { kind: "quick"; minutes: number }
  /** Nothing better to say: when it was last planned, `null` = never. */
  | { kind: "rested"; lastDay: string | null };

export type Proposal<R extends ProposableRecipe = ProposableRecipe> = { day: string; slot: ProposedSlot; recipe: R; reasons: Reason[] };

export type ProposalInput<R extends ProposableRecipe> = {
  /** The week's days still ahead, in order. */
  days: readonly string[];
  recipes: readonly R[];
  pantry: readonly MatchPantryBatch[];
  /** Everything planned from `repeatFreeDays` before the week to its end. */
  planned: readonly PlannedDish[];
  uses?: readonly RecipeUse[];
  rejections?: readonly Rejection[];
  busyEvenings?: ReadonlySet<string>;
  /** The week's Monday; dishes planned from it on count as this week's. */
  monday: string;
};

type Cell = { day: string; slot: ProposedSlot };
type Option<R extends ProposableRecipe> = Cell & { recipe: R; expiring: { key: string; name: string; until: string }[]; match: RecipeMatch<R>; fit: number };

const cellKey = ({ day, slot }: { day: string; slot: string }) => `${day}:${slot}`;

/**
 * The best pair of an empty meal and a recipe is taken, again and again, each recipe once:
 * 1. a recipe that uses up a product going off, the nearest date first, on a day before that date; one product is used up by
 *    one dish, also by one already planned,
 * 2. quick ones for busy evenings (longer ones are never proposed there),
 * 3. the largest share of ingredients at home, then the fewest missing,
 * 4. lunches before dinners, earlier days first.
 *
 * A dish somebody did not want is not proposed again this week. Changing or removing one proposal leaves the others alone:
 * the first round goes as if nothing had been refused, and only then the changed meals choose from what is left.
 */
export function proposeMeals<R extends ProposableRecipe>({
  days, recipes, pantry, planned, uses = [], rejections = [], busyEvenings = new Set(), monday,
}: ProposalInput<R>): Proposal<R>[] {
  if (days.length === 0) return [];
  const taken = new Set(planned.map(cellKey));
  const closed = new Set(rejections.filter((item) => item.closed).map(cellKey));
  const unwanted = new Set(rejections.map(({ recipeId }) => recipeId));
  const plannedIds = new Set(planned.map(({ recipeId }) => recipeId));
  const plannedTitles = new Set(planned.map(({ title }) => itemNameKey(title)));
  const lastDay = new Map<string, string>();
  const slots = new Map<string, Set<MealSlot>>();
  for (const use of uses) {
    if (use.lastDay > (lastDay.get(use.recipeId) ?? "")) lastDay.set(use.recipeId, use.lastDay);
    slots.set(use.recipeId, (slots.get(use.recipeId) ?? new Set()).add(use.slot));
  }
  /** Planned before, but only as a breakfast or a snack. */
  const notAMeal = ({ id }: R) => slots.has(id) && !proposedSlots.some((slot) => slots.get(id)!.has(slot));

  const candidates = recipes.filter((recipe) => !plannedIds.has(recipe.id) && !plannedTitles.has(itemNameKey(recipe.title)) && !notAMeal(recipe));
  const free = new Set(candidates);

  // What somebody has planned to cook uses its products up as well.
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const cooking = planned.flatMap(({ day, recipeId }) => (day >= monday && recipeId ? byId.get(recipeId) : undefined) ?? []);
  const usedBy = (dishes: readonly MatchRecipe[]) => new Set(dishes.flatMap(({ ingredients }) => ingredients.map(ingredientKey)));
  let usedUp = usedBy(cooking);

  // On each day only what has not gone off by then is "at home".
  const lastExpiry = addDays(days[days.length - 1], expiryMarginDays);
  const matches = new Map(days.map((day) => {
    const stock = pantryStock(pantry.filter(({ expiresOn }) => expiresOn === null || expiresOn >= day), day);
    return [day, new Map(candidates.map((recipe) => {
      const expiring = new Map(recipe.ingredients.flatMap((item) => {
        const key = ingredientKey(item);
        const product = item.usuallyAtHome ? undefined : stock.get(key);
        return product?.nearestExpiry && product.nearestExpiry <= lastExpiry ? [[key, { key, name: product.name, until: product.nearestExpiry }] as const] : [];
      }));
      return [recipe, {
        match: matchRecipe(recipe, stock),
        expiring: [...expiring.values()].sort((a, b) => a.until.localeCompare(b.until) || a.name.localeCompare(b.name, "pl")),
      }] as const;
    }))] as const;
  }));

  const fitOf = (day: string, { prepMinutes }: R) => !busyEvenings.has(day) ? 1 : prepMinutes === null ? 2 : prepMinutes <= quickMinutes ? 0 : null;
  const refusedHere = new Set(rejections.map((item) => `${cellKey(item)}:${item.recipeId}`));
  const best = (cells: readonly Cell[], allowed: (cell: Cell, recipe: R) => boolean): Option<R> | undefined => {
    let winner: Option<R> | undefined;
    for (const cell of cells) {
      for (const recipe of free) {
        const fit = fitOf(cell.day, recipe);
        if (fit === null || !allowed(cell, recipe)) continue;
        const { match, expiring } = matches.get(cell.day)!.get(recipe)!;
        const option = { ...cell, recipe, match, fit, expiring: expiring.filter(({ key }) => !usedUp.has(key)) };
        if (!winner || compare(option, winner) < 0) winner = option;
      }
    }
    return winner;
  };

  const take = (option: Option<R>) => {
    free.delete(option.recipe);
    for (const item of option.recipe.ingredients) usedUp.add(ingredientKey(item));
    return option;
  };

  const changedAt = new Map<string, number>();
  for (const item of rejections) changedAt.set(cellKey(item), Math.max(changedAt.get(cellKey(item)) ?? 0, item.at.getTime()));
  const open = proposedSlots.flatMap((slot) => days.map((day) => ({ day, slot }))).filter((cell) => !taken.has(cellKey(cell)));

  const first: Option<R>[] = [];
  for (const cells = [...open]; cells.length > 0;) {
    // A refused dish keeps only the place it was refused in, which is given out again below.
    const option = best(cells, (cell, { id }) => !unwanted.has(id) || refusedHere.has(`${cellKey(cell)}:${id}`));
    if (!option) break;
    first.push(take(option));
    cells.splice(cells.findIndex((cell) => cellKey(cell) === cellKey(option)), 1);
  }
  const chosen = first.filter((option) => !changedAt.has(cellKey(option)));
  for (const option of first) if (changedAt.has(cellKey(option))) free.add(option.recipe);
  usedUp = usedBy([...cooking, ...chosen.map(({ recipe }) => recipe)]);

  // The one changed last chooses last.
  const changed = open.filter((cell) => changedAt.has(cellKey(cell)) && !closed.has(cellKey(cell)))
    .sort((a, b) => changedAt.get(cellKey(a))! - changedAt.get(cellKey(b))!);
  for (const cell of changed) {
    const option = best([cell], (_, { id }) => !unwanted.has(id));
    if (option) chosen.push(take(option));
  }
  return chosen.map(({ day, slot, recipe, expiring, match }): Proposal<R> => {
    const reasons: Reason[] = [];
    if (expiring.length > 0) reasons.push({ kind: "expiring", products: expiring.slice(0, 2).map(({ name, until }) => ({ name, until })) });
    else if (match.available > 0) reasons.push({ kind: "stock", available: match.available, needed: match.needed });
    if (busyEvenings.has(day) && recipe.prepMinutes !== null) reasons.push({ kind: "quick", minutes: recipe.prepMinutes });
    if (reasons.length === 0) reasons.push({ kind: "rested", lastDay: lastDay.get(recipe.id) ?? null });
    return { day, slot, recipe, reasons };
  }).sort((a, b) => a.day.localeCompare(b.day) || proposedSlots.indexOf(a.slot) - proposedSlots.indexOf(b.slot));
}

function compare<R extends ProposableRecipe>(a: Option<R>, b: Option<R>): number {
  const until = (option: Option<R>) => option.expiring[0]?.until ?? "9999";
  // available / needed without division; a recipe without needed ingredients counts as nothing at home.
  const coverage = b.match.available * Math.max(1, a.match.needed) - a.match.available * Math.max(1, b.match.needed);
  return until(a).localeCompare(until(b)) || a.fit - b.fit || coverage || a.match.missing.length - b.match.missing.length
    || proposedSlots.indexOf(a.slot) - proposedSlots.indexOf(b.slot) || a.day.localeCompare(b.day)
    || a.recipe.title.localeCompare(b.recipe.title, "pl") || a.recipe.id.localeCompare(b.recipe.id);
}
