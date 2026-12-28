import { z } from "zod";
import { guardPost, noStoreJson } from "../../lib/guarded-post";
import { captureSaveMaxBytes } from "./limits";
import type { SavedKind, SaveEntry, SaveResponse, SaveResult } from "./protocol";
import { saveEntrySchema } from "./save";
import { captureMaxEntries } from "./types";

export type CaptureSaveDependencies = {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
  save: (userId: string, entries: SaveEntry[]) => Promise<SaveResult[]>;
  /** Told which kinds were saved, so their screens are read again. */
  onSaved: (kinds: ReadonlySet<SavedKind>) => void;
};

const bodySchema = z.strictObject({
  userId: z.string().min(1).max(200),
  entries: z.array(saveEntrySchema).min(1).max(captureMaxEntries)
    .refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length),
});

const json = (body: SaveResponse, status: number) => noStoreJson(body, status);

/**
 * `POST /dodaj/zapis`: the entries the person has checked. Order: same origin (403), session (401), declared size (413),
 * JSON (400), whose draft it is (409 `other_account`: the tab is older than the session). Then 200 with one result per
 * entry; what could not be saved is a result, not an error.
 */
export async function handleCaptureSavePost(request: Request, dependencies: CaptureSaveDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: captureSaveMaxBytes, tooLarge: "Za dużo wpisów naraz." });
  if (!guard.ok) return guard.response;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ ok: false, error: "Nieprawidłowe wpisy. Odśwież stronę i spróbuj ponownie." }, 400);
  if (body.data.userId !== guard.userId) {
    return json({ ok: false, code: "other_account", error: "W tej przeglądarce zalogowano inne konto. Odśwież stronę." }, 409);
  }
  const results = await dependencies.save(guard.userId, body.data.entries);
  const saved = new Set(results.filter(({ status }) => status === "saved").map(({ id }) => id));
  if (saved.size > 0) dependencies.onSaved(new Set(body.data.entries.filter(({ id }) => saved.has(id)).map(({ kind }) => kind)));
  return json({ ok: true, results }, 200);
}
