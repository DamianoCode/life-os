/**
 * From the model's answer to recipes ready for the preview: every value checked and cut to the
 * database's limits, so nothing that passes the preview can fail the save. Pure and client-safe.
 */
import { z } from "zod";
import { AiError } from "../../ai/errors";
import { parseIngredientLine } from "../ingredients";
import { itemNameKey } from "../merge";
import { recipeInputSchema } from "../validation";
import type { IngredientUnit } from "../vocabulary";
import { cleanPdfText } from "./pdf-text";
import {
  cookbookDefaultServings, cookbookMaxIngredients, cookbookMaxRecipesPerFragment,
} from "./limits";

export const cookbookTitleMaxLength = 120;
export const cookbookIngredientNameMaxLength = 120;
export const cookbookNoteMaxLength = 200;
export const cookbookInstructionsMaxLength = 20_000;
const maxServings = 50;
const maxPrepMinutes = 1440;
const maxQuantity = 9_999_999.999;
/** Longest text read from one field of the answer; anything longer is not a cookbook line. */
const rawTextMaxLength = 50_000;

export type CookbookIngredientDraft = {
  name: string;
  quantity: number | null;
  unit: IngredientUnit | null;
  note: string | null;
  /** The base form from the model ("masło" for "masła"), only when it differs from `name`. */
  shoppingName: string | null;
  /** The line as the book prints it, for the preview. */
  line: string;
};

export type CookbookRecipeDraft = {
  title: string;
  /** PDF page of the title, one of the fragment's pages; `null` when the model gave none of them. */
  page: number | null;
  servings: number;
  prepMinutes: number | null;
  /** One step per line. */
  instructions: string;
  ingredients: CookbookIngredientDraft[];
  /** The recipe may continue past the fragment (the model said so, or it had to be cut). */
  incomplete: boolean;
  warnings: string[];
};

export type CookbookFragmentDraft = { recipes: CookbookRecipeDraft[]; warnings: string[] };

export const cookbookWarnings = {
  noServings: `Książka nie podaje liczby porcji — przyjęto ${cookbookDefaultServings}. Sprawdź.`,
  servingsOutOfRange: `Liczba porcji spoza zakresu 1–${maxServings} — sprawdź.`,
  prepOutOfRange: "Czas przygotowania spoza zakresu 1–1440 minut — pominięto go.",
  noPage: "Nie rozpoznano strony. Uzupełnij ją ręcznie.",
  incomplete: "Przepis może być niepełny: ciąg dalszy jest poza odczytanym fragmentem. Sprawdź z książką.",
  noIngredients: "Nie odczytano składników.",
  tooManyIngredients: `Przepis ma więcej niż ${cookbookMaxIngredients} składników — pominięto resztę.`,
  titleCut: `Tytuł skrócono do ${cookbookTitleMaxLength} znaków.`,
  instructionsCut: "Instrukcję skrócono do 20 000 znaków.",
  linesCut: "Część składników była za długa i została skrócona.",
} as const;

const rawText = z.string().max(rawTextMaxLength);
const rawNumber = z.number().finite().nullable().catch(null);
const rawRecipeSchema = z.object({
  title: rawText,
  page: rawNumber,
  servings: rawNumber,
  prepMinutes: rawNumber,
  ingredients: z.array(z.object({ line: rawText, baseName: rawText.nullable().catch(null) })).max(500),
  steps: z.array(rawText).max(500),
  continuesAfterText: z.boolean().catch(false),
});
const rawFragmentSchema = z.object({ recipes: z.array(z.unknown()) });

/** Text on one line: control characters and lone surrogates removed, spaces collapsed. */
export function oneLine(value: string) {
  return cleanPdfText(value).replace(/\s+/g, " ").trim();
}

/** Cuts to `max` UTF-16 units (as the form's zod `.max()` counts) without splitting a surrogate pair. */
export function truncateText(value: string, max: number): string {
  if (value.length <= max) return value;
  let result = "";
  for (const character of value) {
    if (result.length + character.length > max) break;
    result += character;
  }
  return result.trimEnd();
}

/**
 * Measures outside the database's units ("ząbki", "główka", "pęczek"), which the parser leaves in the name.
 * Such an ingredient gets no shopping alias: the shopping list and the pantry would read its amount as
 * pieces of the product ("2 ząbki" + "1 główka" = "3 czosnek").
 */
const measureNouns = new Set([
  "ząbek", "ząbki", "ząbków", "ząbka", "główka", "główki", "główek", "pęczek", "pęczki", "pęczka", "pęczków",
  "garść", "garści", "garstka", "garstki", "kostka", "kostki", "kostek", "puszka", "puszki", "puszek",
  "słoik", "słoiki", "słoika", "słoików", "słoiczek", "plaster", "plastry", "plastra", "plastrów", "plasterek",
  "plasterki", "plasterków", "listek", "listki", "listka", "listków", "liść", "liście", "liścia", "liści",
  "gałązka", "gałązki", "gałązek", "kawałek", "kawałki", "kawałka", "kawałków", "łodyga", "łodygi", "łodyg",
  "kromka", "kromki", "kromek", "torebka", "torebki", "torebek", "laska", "laski", "lasek", "strąk", "strąki",
  "strąka", "strąków", "płat", "płaty", "płatów", "porcja", "porcje", "porcji",
].map(itemNameKey));

const startsWithMeasure = (name: string) => measureNouns.has(itemNameKey(name).split(" ")[0] ?? "");

/**
 * The model's `baseName` as the ingredient's shopping name: only when it says something the name does not
 * (compared without case and Polish letters), cut to 120 characters, and never for an ingredient measured
 * outside the database's units ("2 ząbki czosnku", see `measureNouns`). Shared with "Przepis z linku".
 */
export function shoppingNameFor(ingredient: { name: string; unit: IngredientUnit | null }, baseName: string | null): string | null {
  const base = baseName === null ? "" : truncateText(oneLine(baseName), cookbookIngredientNameMaxLength);
  // "2 ząbki czosnku" keeps its measure in the name; an alias "czosnek" would add it up with "1 główka czosnku".
  const measured = ingredient.unit === null && startsWithMeasure(ingredient.name);
  return !measured && itemNameKey(base) && itemNameKey(base) !== itemNameKey(ingredient.name) ? base : null;
}

/**
 * One ingredient line of a model's answer: parsed in the recipe-line mode, cut to the database's limits,
 * with its shopping name (`shoppingNameFor`). `null` for a sub-heading or a line without a name; `cut`
 * when the name or note had to be shortened. Shared with "Przepis z linku".
 */
export function normalizeIngredient(line: string, baseName: string | null): { ingredient: CookbookIngredientDraft | null; cut: boolean } {
  const text = oneLine(line);
  // Sub-headings ("Ciasto:") are not ingredients, even when the model kept them.
  if (!text || /:$/.test(text)) return { ingredient: null, cut: false };
  const parsed = parseIngredientLine(text, { recipeLine: true });
  if (!parsed) return { ingredient: null, cut: false };
  const name = truncateText(parsed.name.trim(), cookbookIngredientNameMaxLength);
  if (!itemNameKey(name)) return { ingredient: null, cut: false };
  const note = parsed.note ? truncateText(parsed.note, cookbookNoteMaxLength) : null;
  const rounded = parsed.quantity === null ? null : Math.round(parsed.quantity * 1000) / 1000;
  const quantity = rounded !== null && rounded > 0 && rounded <= maxQuantity ? rounded : null;
  const shoppingName = shoppingNameFor({ name, unit: parsed.unit }, baseName);
  return {
    ingredient: { name, quantity, unit: quantity === null && parsed.quantity !== null ? null : parsed.unit, note: note || null, shoppingName, line: text },
    cut: name.length < parsed.name.trim().length || (note?.length ?? 0) < (parsed.note?.length ?? 0),
  };
}

function normalizeSteps(steps: readonly string[]): { instructions: string; cut: boolean } {
  const text = steps.map(oneLine).filter(Boolean).join("\n");
  const instructions = truncateText(text, cookbookInstructionsMaxLength);
  return { instructions, cut: instructions.length < text.length };
}

function normalizeRecipe(raw: z.infer<typeof rawRecipeSchema>, pages: ReadonlySet<number>): CookbookRecipeDraft | null {
  const fullTitle = oneLine(raw.title);
  const title = truncateText(fullTitle, cookbookTitleMaxLength);
  if (!itemNameKey(title)) return null;
  const warnings: string[] = [];
  if (title.length < fullTitle.length) warnings.push(cookbookWarnings.titleCut);

  const page = raw.page !== null && Number.isInteger(raw.page) && pages.has(raw.page) ? raw.page : null;
  if (page === null) warnings.push(cookbookWarnings.noPage);

  let servings = cookbookDefaultServings;
  if (raw.servings === null || !Number.isInteger(raw.servings) || raw.servings < 1) {
    warnings.push(raw.servings === null ? cookbookWarnings.noServings : cookbookWarnings.servingsOutOfRange);
  } else if (raw.servings > maxServings) {
    servings = maxServings;
    warnings.push(cookbookWarnings.servingsOutOfRange);
  } else {
    servings = raw.servings;
  }

  let prepMinutes: number | null = null;
  if (raw.prepMinutes !== null) {
    if (Number.isInteger(raw.prepMinutes) && raw.prepMinutes >= 1 && raw.prepMinutes <= maxPrepMinutes) prepMinutes = raw.prepMinutes;
    else warnings.push(cookbookWarnings.prepOutOfRange);
  }

  const ingredients: CookbookIngredientDraft[] = [];
  let linesCut = false;
  for (const { line, baseName } of raw.ingredients) {
    const { ingredient, cut } = normalizeIngredient(line, baseName);
    if (!ingredient) continue;
    if (ingredients.length === cookbookMaxIngredients) {
      warnings.push(cookbookWarnings.tooManyIngredients);
      break;
    }
    linesCut ||= cut;
    ingredients.push(ingredient);
  }
  if (ingredients.length === 0) warnings.push(cookbookWarnings.noIngredients);
  if (linesCut) warnings.push(cookbookWarnings.linesCut);

  const { instructions, cut } = normalizeSteps(raw.steps);
  if (cut) warnings.push(cookbookWarnings.instructionsCut);
  if (raw.continuesAfterText) warnings.push(cookbookWarnings.incomplete);

  const recipe: CookbookRecipeDraft = {
    title, page, servings, prepMinutes, instructions, ingredients, incomplete: raw.continuesAfterText || cut, warnings,
  };
  // The same schema the save uses: if this ever fails, the recipe is left out instead of failing the save.
  return recipeInputSchema.safeParse(cookbookRecipeInput(recipe)).success ? recipe : null;
}

/** What the save gets for a draft (`createRecipe`), with the book's title and page. */
/** `source.page`: the page to save; `null` clears it, only a missing value falls back to the draft's page. */
export function cookbookRecipeInput(recipe: CookbookRecipeDraft, source: { book?: string | null; page?: number | null } = {}) {
  return {
    title: recipe.title,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    instructions: recipe.instructions,
    sourceUrl: null,
    sourceBook: source.book ?? null,
    sourcePage: source.page === undefined ? recipe.page : source.page,
    ingredients: recipe.ingredients.map(({ name, quantity, unit, note, shoppingName }) => ({
      name, quantity, unit, note, shoppingName, usuallyAtHome: false,
    })),
  };
}

/**
 * Checks the model's answer for one fragment. `pages` are the fragment's page numbers: a recipe's
 * page must be one of them. A malformed answer as a whole is `invalid_response`; a malformed recipe
 * is left out with a warning.
 */
export function normalizeCookbookFragment(raw: unknown, pages: readonly number[]): CookbookFragmentDraft {
  const fragment = rawFragmentSchema.safeParse(raw);
  if (!fragment.success) throw new AiError("invalid_response", "unexpected cookbook answer shape");
  const pageSet = new Set(pages);
  const warnings: string[] = [];
  const recipes: CookbookRecipeDraft[] = [];
  let skipped = 0;
  for (const item of fragment.data.recipes) {
    const parsed = rawRecipeSchema.safeParse(item);
    const recipe = parsed.success ? normalizeRecipe(parsed.data, pageSet) : null;
    if (!recipe) {
      skipped += 1;
      continue;
    }
    if (recipes.length === cookbookMaxRecipesPerFragment) {
      warnings.push(`Fragment ma więcej niż ${cookbookMaxRecipesPerFragment} przepisów — pominięto resztę.`);
      break;
    }
    recipes.push(recipe);
  }
  if (skipped > 0) warnings.push(`Pominięto nieczytelne przepisy: ${skipped}.`);
  return { recipes, warnings };
}
