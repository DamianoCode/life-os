import { z } from "zod";
import type { AiErrorCode } from "../../ai/errors";
import type { AiLimitDecision } from "../../ai/rate-limit";
import { householdIdSchema } from "../validation";
import type { CookbookPage } from "./chunks";
import { cookbookChunkMaxChars, cookbookFragmentMaxChars, cookbookFragmentMaxPages, cookbookMaxPage } from "./limits";
import type { CookbookRecipeDraft } from "./normalize";
import { cleanPdfText } from "./pdf-text";
import type { InFlightDecision } from "./rate-limit";
import type { CookbookFragmentRead } from "./service";

/** A recipe of the household's recipe book with the same title (as the meal plan import compares titles). */
export type CookbookExistingRecipe = { recipeId: string; title: string };
export type CookbookRecipePreview = CookbookRecipeDraft & { existing: CookbookExistingRecipe | null };

/** What the browser gets back; never provider details. `status` is the HTTP status. */
export type CookbookFragmentResponse =
  | { ok: true; recipes: CookbookRecipePreview[]; warnings: string[] }
  | { ok: false; error: string; status: number; code?: AiErrorCode; retryAfterMs?: number; limit?: CookbookLimitKind };

/**
 * Which 429: `busy` (other reads of this person are running; try again in a few seconds) or `daily`
 * (the daily limit of the person or of the instance; the retry time of a sliding window may be
 * seconds or hours, so the import screen keeps its progress and waits for the person).
 */
export type CookbookLimitKind = "busy" | "daily";

export type CookbookRequestDependencies = {
  enabled: () => boolean;
  isMember: (userId: string, householdId: string) => Promise<boolean>;
  limits: { take(userId: string): AiLimitDecision };
  inFlight: { acquire(userId: string): InFlightDecision };
  read: (pages: CookbookPage[], context: { userId: string; householdId: string }) => Promise<CookbookFragmentRead>;
  /** Recipes of the household by title key (`recipeTitleKey`). */
  matchTitles: (userId: string, householdId: string, titles: string[]) => Promise<ReadonlyMap<string, CookbookExistingRecipe>>;
  titleKey: (title: string) => string;
};

export const cookbookDisabled = "Import przepisów z książek jest wyłączony.";
const unavailable = "To gospodarstwo jest już niedostępne.";
const badFragment = "Nieprawidłowy fragment książki. Odśwież stronę i spróbuj ponownie.";
const emptyFragment = "Ten fragment nie ma tekstu.";
export const cookbookFragmentTooLong = `Fragment jest za długi. Wysyłaj najwyżej ${cookbookFragmentMaxPages} stron i ${cookbookFragmentMaxChars} znaków naraz.`;
const failure = (error: string, status: number, code?: AiErrorCode) => ({ ok: false as const, error, status, ...(code ? { code } : {}) });

const bodySchema = z.object({
  pages: z.array(z.object({
    page: z.number().int().min(1).max(cookbookMaxPage),
    // Per page: the chunker cuts longer pages, so anything longer did not come from it.
    text: z.string().max(cookbookChunkMaxChars),
  })).min(1),
});

/** A line of the book that looks like the server's page marker would mislead the model about pages. */
const markerLine = /^[^\S\n]*\[\[\s*strona\s+\d+\s*\]\][^\S\n]*$/gim;

type PagesCheck = { ok: true; pages: CookbookPage[] } | { ok: false; error: string; status: number };

/** Pages in increasing order, within the fragment limits, cleaned like the browser cleans them. */
export function checkFragmentPages(raw: unknown): PagesCheck {
  const body = bodySchema.safeParse(raw);
  if (!body.success) return { ok: false, error: badFragment, status: 400 };
  const { pages } = body.data;
  if (pages.length > cookbookFragmentMaxPages) return { ok: false, error: cookbookFragmentTooLong, status: 413 };
  if (pages.some(({ page }, index) => index > 0 && page <= pages[index - 1].page)) return { ok: false, error: badFragment, status: 400 };
  const cleaned = pages.map(({ page, text }) => ({ page, text: cleanPdfText(text.replace(markerLine, "")) })).filter(({ text }) => text.length > 0);
  if (cleaned.length === 0) return { ok: false, error: emptyFragment, status: 400 };
  if (cleaned.reduce((sum, { text }) => sum + text.length, 0) > cookbookFragmentMaxChars) {
    return { ok: false, error: cookbookFragmentTooLong, status: 413 };
  }
  return { ok: true, pages: cleaned };
}

/**
 * One fragment of a signed-in person, in order of cost: feature switch, the fragment's shape and
 * size, household membership (a database query), reads running at once, the daily limits, the paid
 * read, then which recipes the household already has. Nothing is stored.
 */
export async function readCookbookFragmentForImport(
  userId: string,
  body: unknown,
  dependencies: CookbookRequestDependencies,
): Promise<CookbookFragmentResponse> {
  if (!dependencies.enabled()) return failure(cookbookDisabled, 404);
  const household = householdIdSchema.safeParse(typeof body === "object" && body !== null && "householdId" in body ? body.householdId : null);
  if (!household.success) return failure(unavailable, 403);
  const householdId = household.data;
  const checked = checkFragmentPages(body);
  if (!checked.ok) return failure(checked.error, checked.status);
  if (!(await dependencies.isMember(userId, householdId))) return failure(unavailable, 403);

  const slot = dependencies.inFlight.acquire(userId);
  if (!slot.allowed) return { ...failure(slot.error, 429), retryAfterMs: slot.retryAfterMs, limit: "busy" };
  let result: CookbookFragmentRead;
  try {
    const decision = dependencies.limits.take(userId);
    if (!decision.allowed) return { ...failure(decision.error, 429), retryAfterMs: decision.retryAfterMs, limit: "daily" };
    result = await dependencies.read(checked.pages, { userId, householdId });
  } finally {
    slot.release();
  }
  if (!result.ok) return failure(result.error, 502, result.code);

  const existing = result.recipes.length > 0
    ? await dependencies.matchTitles(userId, householdId, result.recipes.map(({ title }) => title))
    : new Map<string, CookbookExistingRecipe>();
  return {
    ok: true,
    recipes: result.recipes.map((recipe) => {
      const match = existing.get(dependencies.titleKey(recipe.title));
      return { ...recipe, existing: match ? { recipeId: match.recipeId, title: match.title } : null };
    }),
    warnings: result.warnings,
  };
}
