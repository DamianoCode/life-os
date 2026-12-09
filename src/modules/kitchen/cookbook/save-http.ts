import { sameOrigin } from "../../../lib/same-origin";
import { cookbookSaveMaxBytes } from "./limits";
import type { CookbookSaveResult } from "./save";
import { cookbookSaveBadRequest, parseCookbookSave, type CookbookSaveInput } from "./save-input";

export type CookbookSaveHttpDependencies = {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
  /** `null` when the person is not (or no longer) a member of the household, or the key is another household's. */
  save: (userId: string, input: CookbookSaveInput) => Promise<CookbookSaveResult | null>;
};

/** What the import screen gets back. */
export type CookbookSaveResponse =
  | ({ ok: true } & CookbookSaveResult)
  | { ok: false; error: string; errors?: string[] };

const unavailable = "To gospodarstwo jest już niedostępne.";
export const cookbookSaveTooLarge = "Zaznaczone przepisy są za duże na jeden zapis. Odznacz część i zapisz je osobno.";

function json(body: CookbookSaveResponse, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * `POST /przepisy/import/zapis`: the chosen recipes of a cookbook import in (JSON), saved all or
 * none. Order: same origin (403), session (401), declared size before reading the body (413),
 * JSON (400), every recipe checked again (400 with the list), then the save (membership: 403).
 * A Route Handler and not a Server Action: a whole book is more than the action's 1 MB.
 */
export async function handleCookbookSavePost(request: Request, dependencies: CookbookSaveHttpDependencies): Promise<Response> {
  if (!sameOrigin(request.headers)) return json({ ok: false, error: "Odśwież stronę i spróbuj ponownie." }, 403);
  const userId = await dependencies.userId(request.headers);
  if (!userId) return json({ ok: false, error: "Sesja wygasła. Zaloguj się ponownie." }, 401);

  const length = request.headers.get("content-length");
  if (!length || !/^\d+$/.test(length) || Number(length) > cookbookSaveMaxBytes) {
    return json({ ok: false, error: cookbookSaveTooLarge }, 413);
  }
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
  const result = await dependencies.save(userId, parsed.input);
  return result ? json({ ok: true, ...result }, 200) : json({ ok: false, error: unavailable }, 403);
}
