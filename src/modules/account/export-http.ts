import type { ExportFile } from "./export-file";
import { guardMessages, noStoreJson } from "../../lib/guarded-post";
import { createRateLimiter, type RateWindow } from "../../lib/rate-limit";
import { sameOrigin } from "../../lib/same-origin";
import { todayInWarsaw } from "../../lib/warsaw-date";

export const exportLimits: RateWindow[] = [{ max: 10, windowMs: 60 * 60_000 }];

export type ExportDeps<User extends { id: string }> = {
  user: (headers: Headers) => Promise<User | null>;
  build: (user: User, headers: Headers) => Promise<ExportFile>;
  limiter: ReturnType<typeof createRateLimiter>;
};

/** Files prepared at once on the instance: each holds one of the few database connections while it is written. */
const buildsAtOnce = 2;
let building = 0;
/** People whose file is being prepared or downloaded: one at a time, so the disk never holds more than one per person. */
const busy = new Set<string>();

/**
 * `POST /konto/eksport`: a POST, so a link or an image on another site cannot start it, and only from the app's own
 * pages. The body is not read, so its length does not matter.
 */
export async function handleExportPost<User extends { id: string }>(request: Request, { user, build, limiter }: ExportDeps<User>) {
  if (!sameOrigin(request.headers)) return noStoreJson({ ok: false, error: guardMessages.crossSite }, 403);
  const person = await user(request.headers);
  if (!person) return noStoreJson({ ok: false, error: guardMessages.sessionExpired }, 401);
  if (busy.has(person.id)) return noStoreJson({ ok: false, error: "Twój plik jest już przygotowywany albo pobierany. Spróbuj za chwilę." }, 429);
  if (building >= buildsAtOnce) return noStoreJson({ ok: false, error: "Ktoś inny właśnie pobiera swoje dane. Spróbuj za chwilę." }, 429);
  const decision = limiter.take(person.id);
  if (!decision.allowed) {
    return noStoreJson(
      { ok: false, error: `Za dużo pobrań. Spróbuj ponownie za ${Math.ceil(decision.retryAfterMs / 60_000)} min.` },
      429, { "Retry-After": String(Math.ceil(decision.retryAfterMs / 1000)) },
    );
  }
  busy.add(person.id);
  building += 1;
  let file: ExportFile;
  try {
    file = await build(person, request.headers);
  } catch (error) {
    busy.delete(person.id);
    throw error;
  } finally {
    building -= 1;
  }
  file.onClosed(() => busy.delete(person.id));
  return new Response(file.body, {
    headers: {
      "Content-Length": String(file.size),
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="life-os-eksport-${todayInWarsaw()}.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
