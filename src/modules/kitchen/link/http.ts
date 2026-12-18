import { guardPost, noStoreJson as json } from "../../../lib/guarded-post";
import { linkMaxRequestBytes } from "./limits";
import { linkMessages, readRecipeLinkForImport, type RecipeLinkDependencies } from "./request";

export type RecipeLinkHttpDependencies = RecipeLinkDependencies & {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
};

/**
 * `POST /przepisy/import/link`: `{ householdId, url }` in, a draft for "Nowy przepis" out. Order: same
 * origin (403), session (401), declared body size before reading it (413), JSON (400), then
 * `readRecipeLinkForImport`. Always `no-store`; a 429 has `Retry-After`.
 */
export async function handleRecipeLinkPost(request: Request, dependencies: RecipeLinkHttpDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: linkMaxRequestBytes, tooLarge: "Link jest za długi." });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: linkMessages.badRequest }, 400);
  }
  const result = await readRecipeLinkForImport(guard.userId, body, dependencies);
  if (!result.ok) {
    const { status, ...rest } = result;
    const retry: Record<string, string> = rest.retryAfterMs === undefined ? {} : { "Retry-After": String(Math.ceil(rest.retryAfterMs / 1000)) };
    return json(rest, status, retry);
  }
  return json(result, 200);
}
