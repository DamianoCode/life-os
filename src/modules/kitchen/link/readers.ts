import { readJsonLdRecipe } from "./json-ld";
import { readMicrodataRecipe } from "./microdata";
import type { RecipePageReader } from "./types";

/** schema.org/Recipe data the page publishes for search engines. No AI, nothing leaves the server. */
export const jsonLdReader: RecipePageReader = async ({ html }) => readJsonLdRecipe(html);

/** The same schema.org/Recipe as microdata (`itemscope`/`itemprop`), for pages without JSON-LD. No AI. */
export const microdataReader: RecipePageReader = async ({ html }) => readMicrodataRecipe(html);

/** The readers of "Przepis z linku", in order. Step 2 appends the AI reader for pages without either. */
export const recipePageReaders: readonly RecipePageReader[] = [jsonLdReader, microdataReader];
