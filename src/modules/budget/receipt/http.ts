import { guardMessages, guardPost, noStoreJson as json } from "../../../lib/guarded-post";
import { receiptMaxBytes, receiptMaxRequestBytes } from "./limits";
import { readReceiptForForm, type ReceiptRequestDependencies } from "./request";

export type ReceiptHttpDependencies = ReceiptRequestDependencies & {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
};

export const receiptSessionExpired = guardMessages.sessionExpired;

/**
 * `POST /budzet/paragon`: one receipt photo or PDF in, expense form values out (JSON).
 * Order: same origin (403), session (401), declared body size before reading it (413), then
 * the checks of `readReceiptForForm`. Provider errors never reach the response.
 */
export async function handleReceiptPost(request: Request, dependencies: ReceiptHttpDependencies): Promise<Response> {
  const guard = await guardPost(request, {
    userId: dependencies.userId,
    maxBytes: receiptMaxRequestBytes,
    tooLarge: `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.`,
  });
  if (!guard.ok) return guard.response;
  const { userId } = guard;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." }, 400);
  }

  const result = await readReceiptForForm(userId, form, dependencies);
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json(result, 200);
}
