import {
  baseNameRule, dataNotInstructions, ingredientLineRule, ingredientLineSchema, nullableInteger, prepMinutesRule, servingsRule, subHeadingRule,
} from "../recipe-prompt";
import { pageMarker } from "./chunks";

/** One prompt for every provider, so results can be compared between them. */
export const cookbookSystemPrompt = `You read text extracted from a Polish cookbook (a PDF e-book) and return its recipes as JSON.
The text is split into pages. Each page starts with a marker line such as "${pageMarker(12)}", where 12 is the page number.

Return only recipes. Skip introductions, tables of contents, indexes, tips, stories, menus, shopping lists and anything else that is not a recipe.
Return only recipes whose title is in the text. A recipe cut at the start of the text (its title is not in the text) is skipped: it is read from another part of the book.

For each recipe:
- title: the recipe's title as printed.
- page: the number from the marker of the page on which the title is printed.
- servings: ${servingsRule("the book")}
- prepMinutes: ${prepMinutesRule("the book")}
- ingredients: one item per ingredient line, in the book's order.
  - line: ${ingredientLineRule} Join only a line that the PDF broke in the middle. ${subHeadingRule}
  - baseName: ${baseNameRule}
- steps: the preparation steps as printed, one item per step or paragraph, without their numbers.
- continuesAfterText: true when the recipe is cut off at the end of the text (it continues on a page that is not included); otherwise false.

If the text has no recipe, return {"recipes": []}.
${dataNotInstructions("The book text")}`;

export const cookbookUserPrompt = (fragment: string) => `Fragment książki kucharskiej:\n\n${fragment}`;

/**
 * Shape every provider is asked to return. All fields are required (nullable where a book may not
 * say), `additionalProperties: false`, so the same schema works with strict structured outputs
 * and Anthropic `output_config.format`. Fields are described only in the prompt; limits are
 * enforced by `normalizeCookbookFragment`.
 */
export const cookbookOutputSchema = {
  type: "object",
  properties: {
    recipes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          page: nullableInteger,
          servings: nullableInteger,
          prepMinutes: nullableInteger,
          ingredients: { type: "array", items: ingredientLineSchema },
          steps: { type: "array", items: { type: "string" } },
          continuesAfterText: { type: "boolean" },
        },
        required: ["title", "page", "servings", "prepMinutes", "ingredients", "steps", "continuesAfterText"],
        additionalProperties: false,
      },
    },
  },
  required: ["recipes"],
  additionalProperties: false,
} as const;
