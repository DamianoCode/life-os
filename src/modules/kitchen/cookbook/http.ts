import { sameOrigin } from "../../../lib/same-origin";
import { cookbookMaxRequestBytes } from "./limits";
import { readCookbookFragmentForImport, type CookbookRequestDependencies } from "./request";

export type CookbookHttpDependencies = CookbookRequestDependencies & {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
};

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * `POST /przepisy/import/fragment`: the text of one fragment of a cookbook in (JSON, pages with
 * their numbers), recipes for the preview out. Order: same origin (403), session (401), declared
 * body size before reading it (413), JSON (400), then `readCookbookFragmentForImport`.
 */
export async function handleCookbookFragmentPost(request: Request, dependencies: CookbookHttpDependencies): Promise<Response> {
  if (!sameOrigin(request.headers)) return json({ ok: false, error: "Odśwież stronę i spróbuj ponownie." }, 403);
  const userId = await dependencies.userId(request.headers);
  if (!userId) return json({ ok: false, error: "Sesja wygasła. Zaloguj się ponownie." }, 401);

  const length = request.headers.get("content-length");
  if (!length || !/^\d+$/.test(length) || Number(length) > cookbookMaxRequestBytes) {
    return json({ ok: false, error: "Fragment jest za duży." }, 413);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Nieprawidłowy fragment książki. Odśwież stronę i spróbuj ponownie." }, 400);
  }

  const result = await readCookbookFragmentForImport(userId, body, dependencies);
  if (!result.ok) {
    const { status, ...rest } = result;
    // The import screen can wait and go on with the next fragment.
    const retry: Record<string, string> = rest.retryAfterMs === undefined ? {} : { "Retry-After": String(Math.ceil(rest.retryAfterMs / 1000)) };
    return json(rest, status, retry);
  }
  return json(result, 200);
}
