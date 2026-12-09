/**
 * One recipe once per book: fragments overlap by a page, so a recipe near a boundary comes back
 * from two fragments. Pure and client-safe; the import screen (PR D) merges fragment by fragment.
 */
import { itemNameKey } from "../merge";
import type { CookbookRecipeDraft } from "./normalize";

/** The same title (as the meal plan import compares titles) on the same page; a missing page matches any page. */
export function sameCookbookRecipe(a: Pick<CookbookRecipeDraft, "title" | "page">, b: Pick<CookbookRecipeDraft, "title" | "page">) {
  return itemNameKey(a.title) === itemNameKey(b.title) && (a.page === null || b.page === null || a.page === b.page);
}

/** Which copy to keep: complete over cut, then more ingredients, then longer instructions, then one with a page. */
function completeness(recipe: CookbookRecipeDraft): number[] {
  return [recipe.incomplete ? 0 : 1, recipe.ingredients.length, recipe.instructions.length, recipe.page === null ? 0 : 1];
}

function better(a: CookbookRecipeDraft, b: CookbookRecipeDraft): boolean {
  const [x, y] = [completeness(a), completeness(b)];
  for (let index = 0; index < x.length; index += 1) if (x[index] !== y[index]) return x[index] > y[index];
  return false;
}

/**
 * Adds a fragment's recipes to those read so far. A recipe already there is replaced in place by
 * the more complete copy, so the list keeps book order.
 */
export function mergeCookbookRecipes<T extends CookbookRecipeDraft>(current: readonly T[], incoming: readonly T[]): T[] {
  const result = [...current];
  for (const recipe of incoming) {
    const index = result.findIndex((existing) => sameCookbookRecipe(existing, recipe));
    if (index === -1) result.push(recipe);
    else if (better(recipe, result[index])) result[index] = recipe;
  }
  return result;
}
