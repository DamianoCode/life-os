import { readJsonLdRecipe } from "./json-ld";
import type { RecipePageReader } from "./types";

/** schema.org/Recipe data the page publishes for search engines. No AI, nothing leaves the server. */
export const jsonLdReader: RecipePageReader = async ({ html }) => readJsonLdRecipe(html);

/** The readers of "Przepis z linku", in order. Step 2 appends the AI reader for pages without JSON-LD. */
export const recipePageReaders: readonly RecipePageReader[] = [jsonLdReader];
