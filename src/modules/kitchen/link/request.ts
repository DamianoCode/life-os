import { z } from "zod";
import { checkPageUrl, SafeFetchError, safeFetchMessages, type FetchedPage, type SafeFetchErrorCode } from "../../../lib/safe-fetch";
import { AiError, type AiErrorCode } from "../../ai/errors";
import { householdIdSchema, recipeInputSchema } from "../validation";
import { linkAiWarnings } from "./ai";
import { linkPageRequestText, type LinkAi } from "./ai-reader";
import { linkUrlMaxLength } from "./limits";
import type { LinkLimitDecision, LinkSlotDecision } from "./rate-limit";
import type { LinkRecipeDraft, LinkRecipeRead, RecipePageReader } from "./types";
import { recipeUrlKey } from "./url-key";

export type LinkExistingRecipe = { id: string; title: string };
export type LinkExisting = { byUrl?: LinkExistingRecipe; byTitle?: LinkExistingRecipe };

export type RecipeLinkErrorCode = SafeFetchErrorCode | "no_recipe" | "ai_failed";

/** What the browser gets back. `status` is the HTTP status; `code` for fetch errors, no recipe and a failed AI read. */
export type RecipeLinkResponse =
  | { ok: true; recipe: LinkRecipeDraft; warnings: string[]; existing: LinkExisting }
  | { ok: false; error: string; status: number; code?: RecipeLinkErrorCode; retryAfterMs?: number };

export type RecipeLinkDependencies = {
  isMember: (userId: string, householdId: string) => Promise<boolean>;
  limits: { take(userId: string): LinkLimitDecision };
  inFlight: { acquire(userId: string): LinkSlotDecision };
  /** `fetchPublicPage` with the request's signal; tests pass their own resolver and transport through it. */
  fetchPage: (url: string) => Promise<FetchedPage>;
  /** Tried in order; the first recipe wins. Without AI: JSON-LD only. */
  readers: readonly RecipePageReader[];
  /**
   * The configured AI provider for links, or `null` when AI is off (`aiEnabled()`): then a page without
   * JSON-LD is a 422, as without AI ever, and JSON-LD recipes come without shopping names.
   */
  ai?: LinkAi | null;
  findExisting: (userId: string, householdId: string, query: { urlKeys: ReadonlySet<string>; title: string }) => Promise<LinkExisting>;
  signal?: AbortSignal;
  /** One line per failure: the error code and the host (and the AI provider and model), never the full address or the page. */
  log?: (line: string) => void;
};

export const linkMessages = {
  badRequest: "Nieprawidłowe zapytanie. Odśwież stronę i spróbuj ponownie.",
  unavailable: "To gospodarstwo jest już niedostępne.",
  noRecipe: "Na tej stronie nie znalazłem przepisu w formacie, który umiem odczytać. Dodaj go ręcznie.",
  aiNoRecipe: "Na tej stronie nie znalazłem przepisu. Dodaj go ręcznie.",
} as const;

const aiFailure = "Nie udało się odczytać przepisu przez AI. Spróbuj ponownie później albo dodaj go ręcznie.";

/** Polish texts for a failed page read by AI; never a provider's detail. */
export const linkAiErrorMessages: Record<AiErrorCode, string> = {
  timeout: "Odczyt strony przez AI trwał za długo. Spróbuj ponownie albo dodaj przepis ręcznie.",
  input_too_long: "Ta strona jest za długa, żeby odczytać ją przez AI. Dodaj przepis ręcznie.",
  output_too_long: "Ten przepis jest za długi, żeby odczytać go przez AI. Dodaj go ręcznie.",
  refused: "Dostawca AI odmówił odczytu tej strony. Dodaj przepis ręcznie.",
  cancelled: "Przerwano wczytywanie.",
  provider: aiFailure,
  invalid_response: aiFailure,
  empty_input: aiFailure,
  file_unsupported: aiFailure,
};

const aiErrorCode = (error: unknown): AiErrorCode => (error instanceof AiError ? error.code : "provider");

const bodySchema = z.object({
  householdId: householdIdSchema,
  url: z.string().trim().min(1).max(linkUrlMaxLength),
});

/** 400 for what the person typed, 504 for a slow page, 502 for anything the page did. */
const fetchStatus: Record<SafeFetchErrorCode, number> = {
  invalid_url: 400, blocked_address: 400, timeout: 504, too_large: 502, not_html: 422, http_error: 502, too_many_redirects: 502, network: 502,
};

const failure = (error: string, status: number, extra: { code?: RecipeLinkErrorCode; retryAfterMs?: number } = {}) =>
  ({ ok: false as const, error, status, ...extra });

/** The source to save: where the page really is, unless that does not fit `recipes.source_url`; then the given link. */
function sourceUrl(finalUrl: string, requested: URL): string | null {
  for (const candidate of [finalUrl, requested.href]) {
    if (recipeInputSchema.shape.sourceUrl.safeParse(candidate).success) return candidate;
  }
  return null;
}

/** A JSON-LD recipe with the AI's shopping names when the AI limit allows a request; otherwise as it was, with a warning. */
async function withShoppingNames(
  userId: string, read: LinkRecipeRead, ai: LinkAi, signal: AbortSignal | undefined, logAi: (event: string, error: unknown) => void,
): Promise<LinkRecipeRead> {
  // No request, no limit used: nothing to name, or the person has already left.
  if (read.recipe.ingredients.length === 0 || signal?.aborted) return read;
  if (!ai.limits.take(userId).allowed) return { ...read, warnings: [...read.warnings, linkAiWarnings.namesLimit] };
  try {
    const { recipe } = await ai.shoppingNames(read.recipe, signal);
    if (recipe) return { ...read, recipe };
    logAi("ai_names_mismatch", new AiError("invalid_response"));
  } catch (error) {
    logAi("ai_names_error", error);
  }
  return { ...read, warnings: [...read.warnings, linkAiWarnings.namesFailed] };
}

/**
 * One link of a signed-in person, in order of cost: the body's shape and the link itself (no database),
 * household membership (a query), reads running at once, the daily limit (every attempt counts), the
 * fetch, the readers, then AI when it is configured: the page read by AI when no reader found a recipe
 * (its own daily limit, 429 when used up), or else the shopping names of the recipe read (skipped with a
 * warning when the AI limit is used up or the request fails). Last, which recipes the household already
 * has. Nothing is stored.
 */
export async function readRecipeLinkForImport(userId: string, body: unknown, dependencies: RecipeLinkDependencies): Promise<RecipeLinkResponse> {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return failure(linkMessages.badRequest, 400);
  const { householdId } = parsed.data;
  let requested: URL;
  try {
    requested = checkPageUrl(parsed.data.url);
  } catch (error) {
    const code = error instanceof SafeFetchError ? error.code : "invalid_url";
    return failure(safeFetchMessages[code], 400, { code });
  }
  if (!(await dependencies.isMember(userId, householdId))) return failure(linkMessages.unavailable, 403);

  const slot = dependencies.inFlight.acquire(userId);
  if (!slot.allowed) return failure(slot.error, 429, { retryAfterMs: slot.retryAfterMs });
  let page: FetchedPage;
  let read: Awaited<ReturnType<RecipePageReader>> = null;
  try {
    const decision = dependencies.limits.take(userId);
    if (!decision.allowed) return failure(decision.error, 429, { retryAfterMs: decision.retryAfterMs });
    try {
      page = await dependencies.fetchPage(requested.href);
    } catch (error) {
      const code: SafeFetchErrorCode = error instanceof SafeFetchError ? error.code : "network";
      dependencies.log?.(`[przepis-z-linku] ${code} host=${requested.hostname}`);
      return failure(safeFetchMessages[code], fetchStatus[code], { code });
    }
    for (const reader of dependencies.readers) {
      try {
        read = await reader(page, { signal: dependencies.signal });
      } catch {
        // A page the reader cannot cope with (it should not happen: the readers have limits) is "no recipe", not a 500.
        dependencies.log?.(`[przepis-z-linku] reader_error host=${requested.hostname}`);
        read = null;
      }
      if (read) break;
    }
    const ai = dependencies.ai;
    const logAi = (event: string, error: unknown) =>
      dependencies.log?.(`[przepis-z-linku] ${event} code=${aiErrorCode(error)} provider=${ai?.provider} model=${ai?.model} host=${requested.hostname}`);
    if (read && ai) {
      // Shopping names are a bonus: the recipe is already read, so a refusal or a failure only adds a warning.
      read = await withShoppingNames(userId, read, ai, dependencies.signal, logAi);
    } else if (!read && ai) {
      // The AI limit counts paid requests only: a page without text or a read the person has already
      // stopped sends nothing, so it uses up nothing.
      const input = linkPageRequestText(page.html);
      if (!input.text.trim()) return failure(linkMessages.noRecipe, 422, { code: "no_recipe" });
      if (dependencies.signal?.aborted) return failure(linkAiErrorMessages.cancelled, 502, { code: "ai_failed" });
      const decision = ai.limits.take(userId);
      if (!decision.allowed) return failure(decision.error, 429, { retryAfterMs: decision.retryAfterMs });
      try {
        read = (await ai.readPage(input, dependencies.signal)).read;
      } catch (error) {
        logAi("ai_error", error);
        const code = aiErrorCode(error);
        return failure(linkAiErrorMessages[code], code === "timeout" ? 504 : 502, { code: "ai_failed" });
      }
      if (!read) return failure(linkMessages.aiNoRecipe, 422, { code: "no_recipe" });
    }
  } finally {
    slot.release();
  }
  if (!read) return failure(linkMessages.noRecipe, 422, { code: "no_recipe" });

  const recipe = { ...read.recipe, sourceUrl: sourceUrl(page.url, requested) };
  const urlKeys = new Set([recipeUrlKey(requested.href), recipeUrlKey(page.url)].filter((key) => key !== null));
  const existing = await dependencies.findExisting(userId, householdId, { urlKeys, title: recipe.title });
  return { ok: true, recipe, warnings: read.warnings, existing };
}
