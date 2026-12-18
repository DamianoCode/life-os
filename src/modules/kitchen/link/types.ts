import type { IngredientUnit } from "../vocabulary";

/** One ingredient row for the recipe form. */
export type LinkIngredientDraft = {
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  note: string | null;
  usuallyAtHome: boolean;
  /**
   * The product's base form for the shopping list ("masło" for "masła"), from the AI; `null` without AI
   * or when it says nothing the name does not. The form saves it with the row while the name is unchanged.
   */
  shoppingName: string | null;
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
 * One way of reading a recipe out of a fetched page without AI; `null` when it finds none. The request
 * tries the readers in order and takes the first answer; the AI reader (`LinkAi`) comes only after all of them.
 */
export type RecipePageReader = (page: { url: string; html: string }, context: { signal?: AbortSignal }) => Promise<LinkRecipeRead | null>;
