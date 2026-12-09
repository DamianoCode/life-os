import type { AiProviderName } from "../../ai/provider";

/**
 * Every limit of the cookbook import in one place, shared by the browser (chunking, PR D) and the
 * Route Handler (validation). No dependencies: safe for client bundles.
 *
 * Output binds, not context: the model copies every ingredient line and step back, so a fragment's
 * answer is about as long as its text plus the JSON around it. Polish text is roughly 3 characters per
 * token (an estimate; `pnpm run cookbook:try` prints the real count). A chunk has up to 10 000 characters of new pages plus the one page it repeats from the
 * previous chunk: typically 12–13 000 characters (~4500 tokens in, at most ~6000 out), at worst
 * 20 000 (~7000 in, ~9000 out). Both fit the output limits below, and the input fits even small
 * local models (16k context).
 */
export const cookbookChunkMaxChars = 10_000;
/** A chunk ends after this many pages even when they are short (photos, one recipe per page). */
export const cookbookChunkMaxPages = 6;
/**
 * The longest fragment the server accepts: a full chunk plus one overlap page of up to the same size
 * (see `chunkCookbookPages`). Longer pages are cut to `cookbookChunkMaxChars` by the chunker.
 */
export const cookbookFragmentMaxChars = 2 * cookbookChunkMaxChars;
/** The repeated page counts towards `cookbookChunkMaxPages`. */
export const cookbookFragmentMaxPages = cookbookChunkMaxPages;
/**
 * The whole JSON body. A maximal fragment is 20 000 characters: at most 80 KB in UTF-8 (4 bytes for
 * astral characters) or 120 KB if every character were an escaped control code (`\u0001`, 6 bytes).
 */
export const cookbookMaxRequestBytes = 256 * 1024;

/** Highest page number of a PDF the import reads; the same limit as `recipes.source_page`. */
export const cookbookMaxPage = 10_000;
/** Recipes taken from one fragment; more is not a cookbook page, and would not fit the output anyway. */
export const cookbookMaxRecipesPerFragment = 30;
/** Ingredient lines of one recipe; the same cap as the meal plan import. */
export const cookbookMaxIngredients = 60;
/** Servings when the book gives none; the recipe form's default. */
export const cookbookDefaultServings = 4;

/**
 * Time for one fragment, including reading the answer. An estimate, not measured (no call to a
 * real provider yet): ~6000 output tokens at the usual 100+ tokens/s of a small model is about a
 * minute; the rest is for slower models (e.g. Ollama on a CPU) and for the thinking on Anthropic.
 */
export const cookbookRequestTimeoutMs = 180_000;

/**
 * Output token limit per provider: ~6000 tokens of recipes for a typical chunk, ~9000 at worst; Anthropic's limit also
 * covers adaptive thinking, hence the larger margin. Both stay below the ~21 333 tokens at which
 * Anthropic's SDK asks for streaming, and the adapter passes an explicit timeout anyway, which skips
 * that check (`messages.create` computes it only when no timeout is given).
 */
export const cookbookMaxOutputTokens: Record<AiProviderName, number> = {
  "openai-compatible": 12_000,
  openrouter: 12_000,
  anthropic: 16_000,
};

/**
 * Fragments per person and day. A 300-page book is about 75 fragments, so two or three books a day
 * fit. Only a daily window: fragments without recipes (introduction, index) come back in seconds,
 * and a short window would stop an import in the middle of a book. Independent of receipts.
 */
export const cookbookRateLimits = [
  { max: 200, windowMs: 24 * 60 * 60 * 1000 },
] as const;

/** Fragments per 24 hours for the whole instance, all people together; `COOKBOOK_DAILY_LIMIT` overrides it. */
export const cookbookInstanceDailyLimit = 400;
