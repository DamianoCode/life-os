import { weekOf } from "../meal-plan/week";

/** The sheet belongs to the address, so it opens, answers and closes without JavaScript too. */
export const recipeHref = (recipeId: string) => `/przepisy/${recipeId}`;
export const cookRecipeHref = (recipeId: string, servings?: number) => `${recipeHref(recipeId)}?gotuj=${servings ?? "tak"}`;
export const recipeCookingHref = (recipeId: string, cookingId: string) => `${recipeHref(recipeId)}?ugotowane=${cookingId}`;
export const planHref = (householdId: string, day: string) => `/jadlospis?dom=${encodeURIComponent(householdId)}&tydzien=${weekOf(day)}`;
/** A planned dish: to be cooked, or what its cooking took. */
export const cookEntryHref = (householdId: string, day: string, entryId: string) => `${planHref(householdId, day)}&ugotowane=${entryId}`;
