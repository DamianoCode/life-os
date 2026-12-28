import { guardMessages, noStoreJson } from "../../lib/guarded-post";
import { createRateLimiter, type RateWindow } from "../../lib/rate-limit";
import { sameOrigin } from "../../lib/same-origin";
import { todayInWarsaw } from "../../lib/warsaw-date";

export const exportLimits: RateWindow[] = [{ max: 10, windowMs: 60 * 60_000 }];

export type ExportDeps<User extends { id: string }> = {
  user: (headers: Headers) => Promise<User | null>;
  build: (user: User, headers: Headers) => Promise<unknown>;
  limiter: ReturnType<typeof createRateLimiter>;
};

/**
 * `POST /konto/eksport`: a POST, so a link or an image on another site cannot start it, and only from the app's own
 * pages. The body is not read, so its length does not matter.
 */
export async function handleExportPost<User extends { id: string }>(request: Request, { user, build, limiter }: ExportDeps<User>) {
  if (!sameOrigin(request.headers)) return noStoreJson({ ok: false, error: guardMessages.crossSite }, 403);
  const person = await user(request.headers);
  if (!person) return noStoreJson({ ok: false, error: guardMessages.sessionExpired }, 401);
  const decision = limiter.take(person.id);
  if (!decision.allowed) {
    return noStoreJson(
      { ok: false, error: `Za dużo pobrań. Spróbuj ponownie za ${Math.ceil(decision.retryAfterMs / 60_000)} min.` },
      429, { "Retry-After": String(Math.ceil(decision.retryAfterMs / 1000)) },
    );
  }
  return new Response(JSON.stringify(await build(person, request.headers), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="life-os-eksport-${todayInWarsaw()}.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
