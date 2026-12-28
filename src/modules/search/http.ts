import { z } from "zod";
import { guardPost, noStoreJson } from "../../lib/guarded-post";
import { SearchAccessError, type search } from "./service";
import { searchKinds, searchTextMaxLength, type SearchResponse } from "./types";

const bodySchema = z.strictObject({
  text: z.string().max(searchTextMaxLength), householdId: z.string().min(1).max(100).nullable(), kind: z.enum(searchKinds).nullable(),
});
/** The longest text, escaped, with the ids around it. */
const maxBytes = 2_000;

const json = (body: SearchResponse, status: number) => noStoreJson(body, status);

/**
 * `POST /szukaj/wyniki`: results while typing. POST, so the text is in no address: not in a proxy's log, a cache or the
 * browser's history. Same origin (403), session (401), size (413), body (400), membership (403). Nothing is logged.
 */
export async function handleSearchPost(request: Request, { userId, find }: {
  userId: (headers: Headers) => Promise<string | null>;
  find: typeof search;
}): Promise<Response> {
  const guard = await guardPost(request, { userId, maxBytes, tooLarge: "Tekst jest za długi." });
  if (!guard.ok) return guard.response;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ ok: false, error: "Nieprawidłowe zapytanie." }, 400);
  const { text, householdId, kind } = body.data;
  try {
    return json({ ok: true, results: await find(guard.userId, { text, householdId: householdId ?? undefined, kind }) }, 200);
  } catch (error) {
    if (error instanceof SearchAccessError) return json({ ok: false, error: "To gospodarstwo jest niedostępne." }, 403);
    throw error;
  }
}
