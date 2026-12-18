import type { AiProviderName } from "../../ai/provider";

/**
 * Limits of "Przepis z linku" in one place. No runtime dependencies (one type import): safe for client bundles.
 * The cut lengths are the database's (`recipes`, `recipe_ingredients` checks), as in the cookbook import.
 */
export const linkTitleMaxLength = 120;
export const linkIngredientNameMaxLength = 120;
export const linkNoteMaxLength = 200;
export const linkInstructionsMaxLength = 20_000;
export const linkMaxIngredients = 60;
/** Servings when the page gives none; the recipe form's default. */
export const linkDefaultServings = 4;
/** JSON-LD blocks read from one page; real pages have a handful. */
export const linkMaxJsonLdBlocks = 50;

/** The whole JSON body `{ householdId, url }`: a 2000-character link fits with room to spare. */
export const linkMaxRequestBytes = 4 * 1024;
/** Longest link accepted, the same as `recipes.source_url`. */
export const linkUrlMaxLength = 2000;

/**
 * Links per person and day. Every attempt counts, also a failed one: each one makes the server open an
 * address. Separate from the cookbook and receipt counters (those are paid AI reads).
 */
export const linkRateLimits = [{ max: 30, windowMs: 24 * 60 * 60 * 1000 }] as const;
/** Reads running at once per person (another tab, a double click) and in the whole process. */
export const linkConcurrentPerUser = 2;
export const linkConcurrentInstance = 8;
/** How long the screen should wait before trying again when reads are busy. */
export const linkBusyRetryMs = 5_000;

/**
 * The AI reader's input: at most this many characters of the page's main text (`mainPageText`), about
 * 4000 tokens of Polish text (~3 characters per token, as in the cookbook import). A recipe with its
 * introduction fits; the rest of a long page is comments and related posts.
 */
export const linkAiPageTextMaxChars = 12_000;

/**
 * AI requests per person and day ("Przepis z linku" only: separate from the cookbook and receipt counters).
 * One link is one request: the page read by AI, or the shopping names of a JSON-LD recipe. The link limit
 * above (30) still counts every attempt, so this one binds only together with the instance limit.
 */
export const linkAiRateLimits = [{ max: 30, windowMs: 24 * 60 * 60 * 1000 }] as const;
/** AI requests per 24 hours for the whole instance, all people together; `RECIPE_LINK_AI_DAILY_LIMIT` overrides it. */
export const linkAiInstanceDailyLimit = 200;

/**
 * Time for the page read by AI, including reading the answer. One recipe is at most ~4500 tokens out
 * (the model copies lines from at most 12 000 characters); a small model writes 100+ tokens/s, so this
 * leaves room for a slow one. With the fetch (10 s) the request ends within ~70 s: under Cloudflare's
 * 125 s and Traefik's defaults (no limit on waiting for the answer, docs/wdrozenie.md).
 */
export const linkAiPageTimeoutMs = 60_000;
/**
 * Time for the shopping names of a JSON-LD recipe. Short on purpose: the recipe is already read, and a
 * hung provider must not hold it back for long (it then comes without shopping names).
 */
export const linkAiNamesTimeoutMs = 20_000;

/**
 * Output token limits of "Przepis z linku" per provider (`maxOutputTokens`).
 *
 * - Page: one recipe copied from at most 12 000 characters of text (~4000 tokens) plus the JSON around
 *   it, so at most ~4500 tokens and usually 1000–2000. Anthropic's limit also covers adaptive thinking,
 *   hence the larger margin. Far below the ~21 333 tokens at which Anthropic's SDK asks for streaming.
 * - Names: one base form per ingredient (at most 60, a few tokens each): ~600 tokens at most.
 */
export const linkAiPageMaxOutputTokens: Record<AiProviderName, number> = {
  "openai-compatible": 6_000,
  openrouter: 6_000,
  anthropic: 8_000,
};

export const linkAiNamesMaxOutputTokens: Record<AiProviderName, number> = {
  "openai-compatible": 1_500,
  openrouter: 1_500,
  anthropic: 2_500,
};
