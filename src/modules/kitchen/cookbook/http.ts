import { guardPost, noStoreJson as json } from "../../../lib/guarded-post";
import { cookbookMaxRequestBytes } from "./limits";
import { readCookbookFragmentForImport, type CookbookRequestDependencies } from "./request";

export type CookbookHttpDependencies = CookbookRequestDependencies & {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
};


/**
 * `POST /przepisy/import/fragment`: the text of one fragment of a cookbook in (JSON, pages with
 * their numbers), recipes for the preview out. Order: same origin (403), session (401), declared
 * body size before reading it (413), JSON (400), then `readCookbookFragmentForImport`.
 */
export async function handleCookbookFragmentPost(request: Request, dependencies: CookbookHttpDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: cookbookMaxRequestBytes, tooLarge: "Fragment jest za duży." });
  if (!guard.ok) return guard.response;
  const { userId } = guard;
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
