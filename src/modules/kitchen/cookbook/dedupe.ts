/**
 * One recipe once per book: fragments overlap, so a recipe near a boundary comes back from two
 * fragments. Pure and client-safe; the import screen (PR D) merges fragment by fragment.
 *
 * The result does not depend on the order in which fragments arrive (the screen may read them in
 * parallel or retry one): copies are grouped, the best copy of each group is kept, and the list
 * is sorted by page.
 */
import { itemNameKey } from "../merge";
import type { CookbookRecipeDraft } from "./normalize";

type Comparable = Pick<CookbookRecipeDraft, "title" | "page" | "instructions"> & { ingredients: readonly { line: string }[] };

/** What a copy says, apart from where it was found. */
const contentKey = (recipe: Comparable) =>
  `${recipe.ingredients.map(({ line }) => itemNameKey(line)).join("\n")}\n\n${itemNameKey(recipe.instructions)}`;

/**
 * Copies of one recipe: the same title (as the meal plan import compares titles) on the same or the
 * next page (the overlap). A recipe without a page matches only a copy without a page that says the
 * same; it never swallows a recipe whose page is known. Same-titled variants pages apart stay apart.
 */
export function sameCookbookRecipe(a: Comparable, b: Comparable): boolean {
  if (itemNameKey(a.title) !== itemNameKey(b.title)) return false;
  if (a.page === null || b.page === null) return a.page === b.page && contentKey(a) === contentKey(b);
  return Math.abs(a.page - b.page) <= 1;
}

/** Complete over cut, then more ingredients, then longer instructions. */
function completeness(recipe: CookbookRecipeDraft): number[] {
  return [recipe.incomplete ? 0 : 1, recipe.ingredients.length, recipe.instructions.length];
}

/** A total order: the better copy first; ties go to the lower page, then to the content, so any order of input gives the same pick. */
function compareCopies(a: CookbookRecipeDraft, b: CookbookRecipeDraft): number {
  const [x, y] = [completeness(a), completeness(b)];
  for (let index = 0; index < x.length; index += 1) if (x[index] !== y[index]) return y[index] - x[index];
  if (a.page !== b.page) return (a.page ?? Infinity) - (b.page ?? Infinity);
  const [p, q] = [JSON.stringify(a), JSON.stringify(b)];
  return p < q ? -1 : p > q ? 1 : 0;
}

const best = <T extends CookbookRecipeDraft>(copies: readonly T[]) => [...copies].sort(compareCopies)[0];

/** Book order: by page (recipes without one last), then by title, then by content. */
function bookOrder(a: CookbookRecipeDraft, b: CookbookRecipeDraft): number {
  const page = (a.page ?? Infinity) - (b.page ?? Infinity);
  if (page !== 0 && !Number.isNaN(page)) return page;
  const [p, q] = [itemNameKey(a.title), itemNameKey(b.title)];
  if (p !== q) return p < q ? -1 : 1;
  return compareCopies(a, b);
}

/** Every recipe once: each group of copies (`sameCookbookRecipe`, chained over neighbouring pages) gives its best copy. */
export function dedupeCookbookRecipes<T extends CookbookRecipeDraft>(recipes: readonly T[]): T[] {
  const byTitle = new Map<string, T[]>();
  for (const recipe of recipes) {
    const key = itemNameKey(recipe.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), recipe]);
  }
  const result: T[] = [];
  for (const copies of byTitle.values()) {
    const known = copies.filter(({ page }) => page !== null).sort((a, b) => a.page! - b.page!);
    let group: T[] = [];
    for (const copy of known) {
      if (group.length > 0 && copy.page! - group[group.length - 1].page! > 1) {
        result.push(best(group));
        group = [];
      }
      group.push(copy);
    }
    if (group.length > 0) result.push(best(group));

    const unplaced = new Map<string, T[]>();
    for (const copy of copies.filter(({ page }) => page === null)) {
      const key = contentKey(copy);
      unplaced.set(key, [...(unplaced.get(key) ?? []), copy]);
    }
    for (const same of unplaced.values()) result.push(best(same));
  }
  return result.sort(bookOrder);
}

/** Adds a fragment's recipes to those read so far; the same as `dedupeCookbookRecipes` of both lists. */
export function mergeCookbookRecipes<T extends CookbookRecipeDraft>(current: readonly T[], incoming: readonly T[]): T[] {
  return dedupeCookbookRecipes([...current, ...incoming]);
}
