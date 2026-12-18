import { readJsonLdRecipe } from "./json-ld";
import type { RecipePageReader } from "./types";

/** schema.org/Recipe data the page publishes for search engines. No AI, nothing leaves the server. */
export const jsonLdReader: RecipePageReader = async ({ html }) => readJsonLdRecipe(html);

/**
 * The readers of "Przepis z linku" that need no AI, in order. The AI reader (`createLinkAi`) is not one
 * of them: the request calls it only after these found nothing, with its own limit and error messages.
 */
export const recipePageReaders: readonly RecipePageReader[] = [jsonLdReader];
