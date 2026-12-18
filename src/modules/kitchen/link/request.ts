import { z } from "zod";
import { checkPageUrl, SafeFetchError, safeFetchMessages, type FetchedPage, type SafeFetchErrorCode } from "../../../lib/safe-fetch";
import { householdIdSchema, recipeInputSchema } from "../validation";
import { linkUrlMaxLength } from "./limits";
import type { LinkLimitDecision, LinkSlotDecision } from "./rate-limit";
import type { LinkRecipeDraft, RecipePageReader } from "./types";
import { recipeUrlKey } from "./url-key";

export type LinkExistingRecipe = { id: string; title: string };
export type LinkExisting = { byUrl?: LinkExistingRecipe; byTitle?: LinkExistingRecipe };

/** What the browser gets back. `status` is the HTTP status; `code` only for fetch errors. */
export type RecipeLinkResponse =
  | { ok: true; recipe: LinkRecipeDraft; warnings: string[]; existing: LinkExisting }
  | { ok: false; error: string; status: number; code?: SafeFetchErrorCode | "no_recipe"; retryAfterMs?: number };

export type RecipeLinkDependencies = {
  isMember: (userId: string, householdId: string) => Promise<boolean>;
  limits: { take(userId: string): LinkLimitDecision };
  inFlight: { acquire(userId: string): LinkSlotDecision };
  /** `fetchPublicPage` with the request's signal; tests pass their own resolver and transport through it. */
  fetchPage: (url: string) => Promise<FetchedPage>;
  /** Tried in order; the first recipe wins. Step 1 has only JSON-LD. */
  readers: readonly RecipePageReader[];
  findExisting: (userId: string, householdId: string, query: { urlKeys: ReadonlySet<string>; title: string }) => Promise<LinkExisting>;
  signal?: AbortSignal;
  /** One line per failed fetch: the error code and the host, never the full address or the page. */
  log?: (line: string) => void;
};

export const linkMessages = {
  badRequest: "Nieprawidłowe zapytanie. Odśwież stronę i spróbuj ponownie.",
  unavailable: "To gospodarstwo jest już niedostępne.",
  noRecipe: "Na tej stronie nie znalazłem przepisu w formacie, który umiem odczytać. Dodaj go ręcznie.",
} as const;

const bodySchema = z.object({
  householdId: householdIdSchema,
  url: z.string().trim().min(1).max(linkUrlMaxLength),
});

/** 400 for what the person typed, 504 for a slow page, 502 for anything the page did. */
const fetchStatus: Record<SafeFetchErrorCode, number> = {
  invalid_url: 400, blocked_address: 400, timeout: 504, too_large: 502, not_html: 422, http_error: 502, too_many_redirects: 502, network: 502,
};

const failure = (error: string, status: number, extra: { code?: SafeFetchErrorCode | "no_recipe"; retryAfterMs?: number } = {}) =>
  ({ ok: false as const, error, status, ...extra });

/** The source to save: where the page really is, unless that does not fit `recipes.source_url`; then the given link. */
function sourceUrl(finalUrl: string, requested: URL): string | null {
  for (const candidate of [finalUrl, requested.href]) {
    if (recipeInputSchema.shape.sourceUrl.safeParse(candidate).success) return candidate;
  }
  return null;
}

/**
 * One link of a signed-in person, in order of cost: the body's shape and the link itself (no database),
 * household membership (a query), reads running at once, the daily limit (every attempt counts), the
 * fetch, the readers, then which recipes the household already has. Nothing is stored.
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
  } finally {
    slot.release();
  }
  if (!read) return failure(linkMessages.noRecipe, 422, { code: "no_recipe" });

  const recipe = { ...read.recipe, sourceUrl: sourceUrl(page.url, requested) };
  const urlKeys = new Set([recipeUrlKey(requested.href), recipeUrlKey(page.url)].filter((key) => key !== null));
  const existing = await dependencies.findExisting(userId, householdId, { urlKeys, title: recipe.title });
  return { ok: true, recipe, warnings: read.warnings, existing };
}
