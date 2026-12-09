import { sameOrigin } from "./same-origin";

/** JSON answer of a Route Handler: never cached (it is one person's data). */
export function noStoreJson(body: unknown, status: number, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export const guardMessages = {
  crossSite: "Odśwież stronę i spróbuj ponownie.",
  sessionExpired: "Sesja wygasła. Zaloguj się ponownie.",
} as const;

/**
 * The checks every POST Route Handler of the app makes before it reads the body, in this order: same
 * origin (403; Server Actions do it on their own, Route Handlers do not), session (401), and the
 * declared body size (413; a missing or malformed `Content-Length` counts as too large). Membership in
 * the household stays with each feature, because each checks the body's shape first (without the
 * database) and only then asks about the household.
 */
export async function guardPost(request: Request, { userId, maxBytes, tooLarge }: {
  userId: (headers: Headers) => Promise<string | null>;
  maxBytes: number;
  tooLarge: string;
}): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> {
  if (!sameOrigin(request.headers)) return { ok: false, response: noStoreJson({ ok: false, error: guardMessages.crossSite }, 403) };
  const user = await userId(request.headers);
  if (!user) return { ok: false, response: noStoreJson({ ok: false, error: guardMessages.sessionExpired }, 401) };
  const length = request.headers.get("content-length");
  if (!length || !/^\d+$/.test(length) || Number(length) > maxBytes) {
    return { ok: false, response: noStoreJson({ ok: false, error: tooLarge }, 413) };
  }
  return { ok: true, userId: user };
}
