/**
 * "Przepis z linku" with AI: the prompts, the answer schemas and the checks of the answers. Two kinds of
 * request: the page read by AI (pages without schema.org/Recipe data) and the shopping names of a recipe
 * read from JSON-LD. The ingredient rules are the cookbook import's (`recipe-prompt.ts`), and so is the
 * normalization of the lines (`normalizeIngredient`). Pure; the calls are in `ai-reader.ts`.
 */
import { z } from "zod";
import { AiError } from "../../ai/errors";
import { normalizeIngredient, oneLine, shoppingNameFor, truncateText } from "../cookbook/normalize";
import { itemNameKey } from "../merge";
import {
  baseNameRule, dataNotInstructions, ingredientLineRule, ingredientLineSchema, nullableInteger, nullableString, prepMinutesRule,
  servingsRule, subHeadingRule,
} from "../recipe-prompt";
import { recipeInputSchema } from "../validation";
import { linkWarnings } from "./json-ld";
import { linkDefaultServings, linkInstructionsMaxLength, linkMaxIngredients, linkTitleMaxLength } from "./limits";
import type { LinkIngredientDraft, LinkRecipeDraft, LinkRecipeRead } from "./types";

const maxServings = 50;
const maxPrepMinutes = 1440;
/** Longest text read from one field of an answer; anything longer is not a recipe's line (as in the cookbook import). */
const rawTextMaxLength = 50_000;

export const linkAiWarnings = {
  aiRead: "Przepis odczytało AI z treści strony. Sprawdź nazwę, składniki i kroki przed zapisem — AI może się pomylić.",
  namesFailed: "Nie udało się ustalić nazw zakupowych składników — przepis wczytano bez nich.",
  namesLimit: "Nazwy zakupowe składników pominięto: wykorzystano dzienny limit odczytu przez AI.",
} as const;

/** One prompt for every provider, so results can be compared between them. */
export const linkPageSystemPrompt = `You read the text of a Polish recipe web page and return its recipe as JSON.
The text was taken from the page's HTML: menus, sidebars and comments were removed, but some page furniture may remain (tags, buttons, related posts). The page's own title, when known, is given before the text.

Return the one recipe the page is about. If the page has several, return the main one (the one the page's title names).
If the text has no recipe (an article, a list of recipes, a shop page), return {"recipe": null}.
Return only what the text says: do not add ingredients, amounts or steps that are not in it.

For the recipe:
- title: the recipe's title as on the page.
- servings: ${servingsRule("the page")}
- prepMinutes: ${prepMinutesRule("the page")}
- ingredients: one item per ingredient line, in the page's order.
  - line: ${ingredientLineRule} ${subHeadingRule}
  - baseName: ${baseNameRule}
- steps: the preparation steps as on the page, one item per step or paragraph, without their numbers. Leave out the introduction, stories and anything that is not a step.

${dataNotInstructions("The page text")}`;

/** The page's text, with its own title (OpenGraph or `<h1>`) as a hint. No address, no one's data. */
export const linkPageUserPrompt = (text: string, titleHint: string | null) =>
  `${titleHint ? `Tytuł strony: ${titleHint}\n\n` : ""}Treść strony:\n\n${text}`;

/**
 * Shape every provider is asked to return: the recipe or `null`. All fields required (nullable where a
 * page may not say), `additionalProperties: false`, as `cookbookOutputSchema`, so it works with strict
 * structured outputs and Anthropic `output_config.format`. Limits are enforced by `normalizeLinkPageAnswer`.
 */
export const linkPageOutputSchema = {
  type: "object",
  properties: {
    recipe: {
      anyOf: [
        {
          type: "object",
          properties: {
            title: { type: "string" },
            servings: nullableInteger,
            prepMinutes: nullableInteger,
            ingredients: { type: "array", items: ingredientLineSchema },
            steps: { type: "array", items: { type: "string" } },
          },
          required: ["title", "servings", "prepMinutes", "ingredients", "steps"],
          additionalProperties: false,
        },
        { type: "null" },
      ],
    },
  },
  required: ["recipe"],
  additionalProperties: false,
} as const;

export const linkNamesSystemPrompt = `You get a numbered list of ingredients of a Polish recipe and return the product of each as JSON.
For each item return baseName: ${baseNameRule}
Return {"baseNames": [...]} with exactly one item per ingredient, in the same order: as many items as there are ingredients.
${dataNotInstructions("The list")}`;

/** Only the ingredients' names, numbered: no page, no address, no one's data. */
export const linkNamesUserPrompt = (names: readonly string[]) =>
  `Składniki (${names.length}):\n${names.map((name, index) => `${index + 1}. ${name}`).join("\n")}`;

export const linkNamesOutputSchema = {
  type: "object",
  properties: { baseNames: { type: "array", items: nullableString } },
  required: ["baseNames"],
  additionalProperties: false,
} as const;

const rawText = z.string().max(rawTextMaxLength);
const rawNumber = z.number().finite().nullable().catch(null);
const rawRecipeSchema = z.object({
  title: rawText,
  servings: rawNumber,
  prepMinutes: rawNumber,
  ingredients: z.array(z.object({ line: rawText, baseName: rawText.nullable().catch(null) })).max(500),
  steps: z.array(rawText).max(500),
});
const rawPageAnswerSchema = z.object({ recipe: z.unknown() });
const rawNamesAnswerSchema = z.object({ baseNames: z.array(rawText.nullable().catch(null)).max(500) });

function servingsOf(raw: number | null, warnings: string[]) {
  if (raw === null || !Number.isInteger(raw) || raw < 1) {
    warnings.push(raw === null ? linkWarnings.noServings : linkWarnings.servingsOutOfRange);
    return linkDefaultServings;
  }
  if (raw > maxServings) {
    warnings.push(linkWarnings.servingsOutOfRange);
    return maxServings;
  }
  return raw;
}

function prepMinutesOf(raw: number | null, warnings: string[]) {
  if (raw === null) return null;
  if (Number.isInteger(raw) && raw >= 1 && raw <= maxPrepMinutes) return raw;
  warnings.push(linkWarnings.prepOutOfRange);
  return null;
}

function ingredientsOf(lines: z.infer<typeof rawRecipeSchema>["ingredients"], warnings: string[]): LinkIngredientDraft[] {
  const ingredients: LinkIngredientDraft[] = [];
  let cut = false;
  for (const { line, baseName } of lines) {
    const { ingredient, cut: lineCut } = normalizeIngredient(line, baseName);
    if (!ingredient) continue;
    if (ingredients.length === linkMaxIngredients) {
      warnings.push(linkWarnings.tooManyIngredients);
      break;
    }
    cut ||= lineCut;
    const { name, quantity, unit, note, shoppingName } = ingredient;
    ingredients.push({ quantity, unit, name, note, usuallyAtHome: false, shoppingName });
  }
  if (cut) warnings.push(linkWarnings.linesCut);
  if (ingredients.length === 0) warnings.push(linkWarnings.noIngredients);
  else if (ingredients.every(({ quantity }) => quantity === null)) warnings.push(linkWarnings.noQuantities);
  return ingredients;
}

/**
 * The model's answer for a page → a draft for the form, every value within the database's limits, with
 * the "read by AI" warning first. `null` when the model found no recipe (or one without a title). An
 * answer of the wrong shape, or a draft the save would refuse, is `invalid_response`.
 */
export function normalizeLinkPageAnswer(raw: unknown): LinkRecipeRead | null {
  const answer = rawPageAnswerSchema.safeParse(raw);
  if (!answer.success) throw new AiError("invalid_response", "unexpected page answer shape");
  if (answer.data.recipe === null) return null;
  const parsed = rawRecipeSchema.safeParse(answer.data.recipe);
  if (!parsed.success) throw new AiError("invalid_response", "unexpected recipe shape");
  const fullTitle = oneLine(parsed.data.title);
  const title = truncateText(fullTitle, linkTitleMaxLength);
  if (!itemNameKey(title)) return null;

  const warnings: string[] = [linkAiWarnings.aiRead];
  if (title.length < fullTitle.length) warnings.push(linkWarnings.titleCut);
  const servings = servingsOf(parsed.data.servings, warnings);
  const prepMinutes = prepMinutesOf(parsed.data.prepMinutes, warnings);
  const ingredients = ingredientsOf(parsed.data.ingredients, warnings);
  const steps = parsed.data.steps.map(oneLine).filter(Boolean).join("\n");
  const instructions = truncateText(steps, linkInstructionsMaxLength);
  if (instructions.length < steps.length) warnings.push(linkWarnings.instructionsCut);
  if (!instructions) warnings.push(linkWarnings.noInstructions);

  const recipe: LinkRecipeDraft = {
    title, servings, prepMinutes, instructions, sourceUrl: null, sourceBook: null, sourcePage: null, ingredients,
  };
  // The same schema the save uses: what the form gets can be saved as it is.
  if (!recipeInputSchema.safeParse(recipe).success) throw new AiError("invalid_response", "draft fails recipe validation");
  return { recipe, warnings };
}

/** What the names request sends: each ingredient's name, in the recipe's order. */
export const linkNamesInput = (recipe: LinkRecipeDraft) => recipe.ingredients.map(({ name }) => name);

/**
 * The model's base forms → the recipe with shopping names (`shoppingNameFor`, the cookbook's rule).
 * `null` when the answer does not have exactly one item per ingredient: the order cannot be trusted
 * then, so no name is used. An answer of the wrong shape is `invalid_response`.
 */
export function applyShoppingNames(recipe: LinkRecipeDraft, raw: unknown): LinkRecipeDraft | null {
  const answer = rawNamesAnswerSchema.safeParse(raw);
  if (!answer.success) throw new AiError("invalid_response", "unexpected names answer shape");
  const { baseNames } = answer.data;
  if (baseNames.length !== recipe.ingredients.length) return null;
  const named = {
    ...recipe,
    ingredients: recipe.ingredients.map((ingredient, index) => ({ ...ingredient, shoppingName: shoppingNameFor(ingredient, baseNames[index]) })),
  };
  return recipeInputSchema.safeParse(named).success ? named : null;
}
