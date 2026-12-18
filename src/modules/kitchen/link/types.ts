import type { IngredientUnit } from "../vocabulary";

/** One ingredient row for the recipe form. Step 2 (AI) may add the shopping name. */
export type LinkIngredientDraft = {
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  note: string | null;
  usuallyAtHome: boolean;
};

/** What a link fills in "Nowy przepis": the form's values without an id (`RecipeFormValues`). */
export type LinkRecipeDraft = {
  title: string;
  servings: number;
  prepMinutes: number | null;
  /** One step per line. */
  instructions: string;
  sourceUrl: string | null;
  sourceBook: null;
  sourcePage: null;
  ingredients: LinkIngredientDraft[];
};

export type LinkRecipeRead = { recipe: LinkRecipeDraft; warnings: string[] };

/**
 * One way of reading a recipe out of a fetched page; `null` when it finds none. The request tries the
 * readers in order and takes the first answer: today only JSON-LD, step 2 adds the AI reader after it.
 */
export type RecipePageReader = (page: { url: string; html: string }, context: { signal?: AbortSignal }) => Promise<LinkRecipeRead | null>;
