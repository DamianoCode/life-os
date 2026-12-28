import type { AiProviderName } from "../../ai/provider";

/**
 * Every limit of the cookbook import in one place, shared by the browser (chunking, PR D) and the
 * Route Handler (validation). No dependencies: safe for client bundles.
 *
 * Output binds, not context: the model copies every ingredient line and step back, so a fragment's
 * answer is about as long as its text plus the JSON around it. Polish text is roughly 3 characters per
 * token (an estimate; `pnpm run cookbook:try` prints the real count). A fragment has up to 12 000
 * characters of new pages plus up to 1500 characters repeated from the end of the page before:
 * at most 13 500 characters, ~4500 tokens in and at most ~6000 out. That fits the output limits
 * below, and the input fits even small local models (16k context).
 */
export const cookbookChunkMaxChars = 12_000;
/** A chunk ends after this many new pages even when they are short (photos, one recipe per page). */
export const cookbookChunkMaxPages = 6;
/**
 * The overlap: the end of the previous page (up to this many characters, from a line start) is
 * repeated at the start of the next fragment, so a recipe that starts near the bottom of a page
 * and goes on over the page break is read whole from one fragment.
 */
export const cookbookOverlapMaxChars = 1_500;
/** The longest fragment the server accepts: a full chunk plus its overlap. Longer pages are cut by the chunker. */
export const cookbookFragmentMaxChars = cookbookChunkMaxChars + cookbookOverlapMaxChars;
/** New pages plus the page the overlap comes from. */
export const cookbookFragmentMaxPages = cookbookChunkMaxPages + 1;
/**
 * The whole JSON body. A maximal fragment is 13 500 characters: at most 54 KB in UTF-8 (4 bytes for
 * astral characters) or 81 KB if every character were an escaped control code (`\u0001`, 6 bytes).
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
 * Output token limit per provider: at most ~6000 tokens of recipes for a full fragment; Anthropic's limit also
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

/** Fragment reads running at once: per person (the import screen reads one at a time, a second tab gets one more) and per process. */
export const cookbookConcurrentPerUser = 2;
export const cookbookConcurrentInstance = 6;

/** Fragments per 24 hours for the whole instance, all people together; `COOKBOOK_DAILY_LIMIT` overrides it. */
export const cookbookInstanceDailyLimit = 400;

/**
 * Saving the chosen recipes (`POST /przepisy/import/zapis`), all in one request and one transaction.
 * A typical recipe of the preview is ~3 KB of JSON (10 ingredients, ~1500 characters of steps), so a
 * 300-recipe book is ~1 MB: already the default 1 MB limit of a Server Action, hence a Route Handler
 * with its own limit. 16 MiB holds ~5000 typical recipes, or ~160 that use every limit of
 * `normalizeCookbookFragment` (60 ingredients and 20 000 characters of steps, ~100 KB each); the
 * import screen checks the size before sending and asks to save fewer at once.
 */
export const cookbookSaveMaxBytes = 16 * 1024 * 1024;
/** Saves per person in 24 hours, repeats of the same save not counted. A book is one save, so this is far above a real day. */
export const cookbookSavesPerDay = 20;
/** Recipes in one save: far above a book (~200 chunks a day, rarely more than a few recipes each). */
export const cookbookSaveMaxRecipes = 1_000;
