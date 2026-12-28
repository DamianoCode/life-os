import { RowLimitError } from "../../../db/row-limit";
import { guardPost, noStoreJson } from "../../../lib/guarded-post";
import { errorSummary } from "../cookbook/save-http";
import { parseChangesRequest, type ParsedChange } from "./input";
import { changesMaxBytes, type ChangeResult, type ChangesResponse } from "./protocol";

export type ShoppingChangesDependencies = {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
  /** `null` when the person is not (or no longer) a member of the household. */
  apply: (userId: string, householdId: string, changes: ParsedChange[]) => Promise<ChangeResult[] | null>;
  /** Server log; gets only our own words and error codes, never item names. */
  log?: (line: string) => void;
};

const json = (body: ChangesResponse, status: number) => noStoreJson(body, status);

/**
 * `POST /zakupy/zmiany`: changes made on the shopping list, sent from the phone's queue. Order: same origin (403),
 * session (401), declared size (413), JSON and envelope (400), the queue's owner against the session (409
 * `other_account`), membership (403 `no_access`). Then 200 with one result per change; conflicts are results, not errors.
 * The browser tells from the status whether to keep the queue: see `sender.ts`.
 */
export async function handleShoppingChangesPost(request: Request, dependencies: ShoppingChangesDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: changesMaxBytes, tooLarge: "Za dużo zmian naraz." });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const input = parseChangesRequest(body);
  if (!input) return json({ ok: false, error: "Nieprawidłowe zmiany listy zakupów." }, 400);
  if (input.userId !== guard.userId) {
    return json({ ok: false, code: "other_account", error: "Te zmiany należą do innego konta." }, 409);
  }
  let results: ChangeResult[] | null;
  try {
    results = await dependencies.apply(guard.userId, input.householdId, input.changes);
  } catch (error) {
    // Not a 5xx: the phone would send the same again and again. It keeps the changes and says that they did not go.
    if (error instanceof RowLimitError) return json({ ok: false, error: error.message }, 409);
    (dependencies.log ?? console.error)(`[zakupy] zapis zmian nie powiódł się: ${errorSummary(error)}`);
    return json({ ok: false, error: "Nie udało się zapisać zmian. Spróbuj ponownie." }, 500);
  }
  if (!results) return json({ ok: false, code: "no_access", error: "To gospodarstwo jest już niedostępne." }, 403);
  return json({ ok: true, results }, 200);
}
