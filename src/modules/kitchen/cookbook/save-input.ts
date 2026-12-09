/**
 * What the import screen sends to save the chosen recipes, checked again on the server: the browser
 * is not trusted, even though every recipe passed `normalizeCookbookFragment` before the preview.
 * Text is cleaned the same way (control characters, lone surrogates; titles on one line), then each
 * recipe must pass `recipeInputSchema`, like the recipe editor. Pure and client-safe (the screen
 * uses the types and limits).
 */
import { z } from "zod";
import { itemNameKey } from "../merge";
import { householdIdSchema, recipeInputSchema, recipeSourceBookMaxLength, type RecipeInput } from "../validation";
import { ingredientUnits } from "../vocabulary";
import { cookbookSaveMaxRecipes } from "./limits";
import { cookbookTitleMaxLength, oneLine } from "./normalize";
import { cleanPdfText } from "./pdf-text";

/** Longest raw text accepted in one field before cleaning; cleaning only shortens. */
const rawMax = 50_000;
const raw = z.string().max(rawMax);
const rawOptional = raw.nullable();

const ingredientSchema = z.strictObject({
  name: raw,
  quantity: z.number().nullable(),
  unit: z.enum(ingredientUnits).nullable(),
  note: rawOptional,
  shoppingName: rawOptional,
});

const recipeSchema = z.strictObject({
  title: raw,
  servings: z.number(),
  prepMinutes: z.number().nullable(),
  instructions: raw,
  /** The page to save ("s. N"): the book's printed number or the page of the file; `null` for none. */
  sourcePage: z.number().nullable(),
  /** `sourcePage` is the page of the PDF file ("s. N pliku"), not the book's printed number. */
  sourcePageInFile: z.boolean(),
  ingredients: z.array(ingredientSchema).max(500),
});

export type CookbookSaveRecipe = z.input<typeof recipeSchema>;

const bodySchema = z.strictObject({
  householdId: householdIdSchema,
  requestKey: z.uuid(),
  book: raw,
  recipes: z.array(z.unknown()).min(1).max(cookbookSaveMaxRecipes),
  /**
   * Titles the person chose to save although the household has a recipe with the same title (as the
   * meal plan import compares titles). Any other such title makes the save answer with the list.
   */
  allowDuplicates: z.array(z.string().max(1_000)).max(cookbookSaveMaxRecipes),
});

export type CookbookSaveBody = Omit<z.input<typeof bodySchema>, "recipes"> & { recipes: CookbookSaveRecipe[] };

export type CookbookSaveInput = {
  householdId: string;
  requestKey: string;
  book: string;
  recipes: RecipeInput[];
  /** Title keys (`recipeTitleKey`) that may be saved next to an existing recipe of the same title. */
  allowDuplicates: string[];
};

export type CookbookSaveParse = { ok: true; input: CookbookSaveInput } | { ok: false; errors: string[] };

export const cookbookSaveBadRequest = "Nieprawidłowy zapis importu. Odśwież stronę i spróbuj ponownie.";
export const cookbookBookTitleError = `Podaj tytuł książki (najwyżej ${recipeSourceBookMaxLength} znaków).`;
export const cookbookNoRecipesError = "Zaznacz co najmniej jeden przepis.";
export const cookbookTooManyRecipesError = `Jednym zapisem można dodać najwyżej ${cookbookSaveMaxRecipes} przepisów.`;

/** The book's title as it is saved: one line, cleaned; `null` when empty or too long. */
export function cookbookBookTitle(value: string): string | null {
  const title = oneLine(value);
  return title && title.length <= recipeSourceBookMaxLength ? title : null;
}

/** A recipe's title after the person's edit: one line, cleaned; `null` when empty or too long. */
export function cookbookRecipeTitle(value: string): string | null {
  const title = oneLine(value);
  return title && title.length <= cookbookTitleMaxLength ? title : null;
}

const fieldMessages: Record<string, string> = {
  title: `nazwa musi mieć od 1 do ${cookbookTitleMaxLength} znaków`,
  servings: "liczba porcji musi być od 1 do 50",
  prepMinutes: "czas przygotowania musi być od 1 do 1440 minut",
  instructions: "instrukcja może mieć najwyżej 20 000 znaków",
  sourcePage: "strona musi być od 1 do 10 000",
  ingredients: "nieprawidłowy składnik",
};

const optionalLine = (value: string | null) => {
  const line = value === null ? "" : oneLine(value);
  return line || null;
};

function recipeInput(recipe: CookbookSaveRecipe, book: string): RecipeInput {
  return {
    title: oneLine(recipe.title),
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    instructions: cleanPdfText(recipe.instructions),
    sourceUrl: null,
    sourceBook: book,
    sourcePage: recipe.sourcePage,
    sourcePageInFile: recipe.sourcePage !== null && recipe.sourcePageInFile,
    ingredients: recipe.ingredients.map((ingredient) => ({
      name: oneLine(ingredient.name),
      quantity: ingredient.quantity,
      unit: ingredient.unit,
      note: optionalLine(ingredient.note),
      shoppingName: optionalLine(ingredient.shoppingName),
      usuallyAtHome: false,
    })),
  };
}

/**
 * Checks a save request. Every recipe is checked, and every problem is listed with the recipe's
 * number and title, so the screen can show what to fix; nothing is saved unless all pass.
 */
export function parseCookbookSave(raw: unknown): CookbookSaveParse {
  const body = bodySchema.safeParse(raw);
  if (!body.success) {
    const recipesIssue = body.error.issues.find(({ path }) => path[0] === "recipes");
    if (recipesIssue?.code === "too_small") return { ok: false, errors: [cookbookNoRecipesError] };
    if (recipesIssue?.code === "too_big") return { ok: false, errors: [cookbookTooManyRecipesError] };
    if (body.error.issues.some(({ path }) => path[0] === "book")) return { ok: false, errors: [cookbookBookTitleError] };
    return { ok: false, errors: [cookbookSaveBadRequest] };
  }
  const { householdId, requestKey } = body.data;
  const book = cookbookBookTitle(body.data.book);
  if (!book) return { ok: false, errors: [cookbookBookTitleError] };

  const errors: string[] = [];
  const recipes: RecipeInput[] = [];
  body.data.recipes.forEach((item, index) => {
    const shape = recipeSchema.safeParse(item);
    if (!shape.success) {
      errors.push(`Przepis ${index + 1}: ${cookbookSaveBadRequest}`);
      return;
    }
    const input = recipeInput(shape.data, book);
    const checked = recipeInputSchema.safeParse(input);
    if (!checked.success) {
      const field = String(checked.error.issues[0]?.path[0] ?? "");
      const title = input.title ? ` („${input.title.slice(0, cookbookTitleMaxLength)}”)` : "";
      errors.push(`Przepis ${index + 1}${title}: ${fieldMessages[field] ?? "nieprawidłowe dane"}.`);
      return;
    }
    recipes.push(input);
  });
  if (errors.length > 0) return { ok: false, errors };
  const allowDuplicates = [...new Set(body.data.allowDuplicates.map((title) => itemNameKey(oneLine(title))).filter(Boolean))];
  return { ok: true, input: { householdId, requestKey, book, recipes, allowDuplicates } };
}
