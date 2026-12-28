import { guardPost, noStoreJson as json } from "../../../lib/guarded-post";
import { rowLimits } from "../../../db/row-limit";
import { cookbookSaveMaxBytes, cookbookSavesPerDay } from "./limits";
import type { CookbookDuplicate, CookbookSaveResult } from "./save";
import { cookbookSaveBadRequest, parseCookbookSave, type CookbookSaveInput } from "./save-input";

export type CookbookSaveHttpDependencies = {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
  /** `null` when the person is not (or no longer) a member of the household, or the key is another household's. */
  save: (userId: string, input: CookbookSaveInput) => Promise<CookbookSaveResult | null>;
  /** Server log; gets only our own words and error codes, never the recipes. */
  log?: (line: string) => void;
};

/** What the import screen gets back. */
export type CookbookSaveResponse =
  | { ok: true; replayed: boolean; created: number; book: string }
  | { ok: false; error: string; errors?: string[]; code?: "key_reused" | "duplicates"; duplicates?: CookbookDuplicate[] };

const unavailable = "To gospodarstwo jest już niedostępne.";
export const cookbookSaveTooLarge = "Zaznaczone przepisy są za duże na jeden zapis. Odznacz część i zapisz je osobno.";
export const cookbookSaveFailed = "Nie udało się zapisać przepisów. Nic nie zostało zapisane — spróbuj ponownie.";
export const cookbookKeyReused = "Ten zapis był już wysłany z innym wyborem przepisów. Sprawdź listę przepisów tej książki i zapisz ponownie.";
export const cookbookDuplicatesMessage = "Te przepisy są już w książce przepisów. Odznacz je albo zaznacz ponownie, żeby zapisać je jako osobne przepisy:";

export const cookbookDailyLimitMessage = `Zapisano już ${cookbookSavesPerDay} importów w ciągu doby. Nic nie zapisano. Zostaw tę kartę otwartą i zapisz jutro.`;

export function cookbookRecipeLimitMessage(left: number): string {
  const limit = `Gospodarstwo może mieć najwyżej ${rowLimits.recipes.max} przepisów. Nic nie zapisano.`;
  return left === 0 ? `${limit} Usuń niepotrzebne i spróbuj ponownie.` : `${limit} Zmieści się jeszcze: ${left}. Odznacz część przepisów i zapisz ponownie.`;
}

/**
 * A database error as a log line: its class and SQLSTATE only. Drizzle's `DrizzleQueryError` puts the
 * query and its parameters (titles, steps, ingredients) in the message, so the error itself is never logged.
 */
export function errorSummary(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  const cause = error instanceof Error ? error.cause : undefined;
  const code = [error, cause].map((item) => (typeof item === "object" && item !== null && "code" in item ? item.code : undefined))
    .find((value): value is string => typeof value === "string" && /^[0-9A-Z]{5}$/.test(value));
  return code ? `${name} ${code}` : name;
}

/**
 * `POST /przepisy/import/zapis`: the chosen recipes of a cookbook import in (JSON), saved all or
 * none. Order: same origin (403), session (401), declared size before reading the body (413),
 * JSON (400), every recipe checked again (400 with the list), then the save: membership (403), a
 * reused key with other recipes (409 `key_reused`), titles the household has now (409 `duplicates`).
 * A Route Handler and not a Server Action: a whole book is more than the action's 1 MB.
 */
export async function handleCookbookSavePost(request: Request, dependencies: CookbookSaveHttpDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: cookbookSaveMaxBytes, tooLarge: cookbookSaveTooLarge });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: cookbookSaveBadRequest }, 400);
  }
  const parsed = parseCookbookSave(body);
  if (!parsed.ok) {
    const [first, ...rest] = parsed.errors;
    return rest.length === 0 && !first.startsWith("Przepis ")
      ? json({ ok: false, error: first }, 400)
      : json({ ok: false, error: "Popraw przepisy i zapisz ponownie:", errors: parsed.errors }, 400);
  }
  let result: CookbookSaveResult | null;
  try {
    result = await dependencies.save(guard.userId, parsed.input);
  } catch (error) {
    (dependencies.log ?? console.error)(`[import książek] zapis nie powiódł się: ${errorSummary(error)}`);
    return json({ ok: false, error: cookbookSaveFailed }, 500);
  }
  if (!result) return json({ ok: false, error: unavailable }, 403);
  switch (result.kind) {
    case "saved":
      return json({ ok: true, replayed: result.replayed, created: result.created, book: result.book }, 200);
    case "key_reused":
      return json({ ok: false, code: "key_reused", error: cookbookKeyReused }, 409);
    case "duplicates":
      return json({ ok: false, code: "duplicates", error: cookbookDuplicatesMessage, duplicates: result.duplicates }, 409);
    case "daily_limit":
      return json({ ok: false, error: cookbookDailyLimitMessage }, 429);
    case "recipe_limit":
      return json({ ok: false, error: cookbookRecipeLimitMessage(result.left) }, 409);
  }
}
