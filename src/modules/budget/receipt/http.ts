import { receiptMaxBytes, receiptMaxRequestBytes } from "./limits";
import { readReceiptForForm, type ReceiptRequestDependencies } from "./request";

export type ReceiptHttpDependencies = ReceiptRequestDependencies & {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
};

export const receiptSessionExpired = "Sesja wygasła. Zaloguj się ponownie.";

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Server Actions compare the Origin with the app's host on their own; a Route Handler does not, so
 * this one does it to stop cross-site form posts (CSRF). Like Next.js, the host comes from
 * `x-forwarded-host` or `host`. A browser `fetch` POST always sends `Origin`.
 */
export function sameOrigin(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host")?.split(",")[0].trim() || headers.get("host");
  if (!origin || !host || !URL.canParse(origin)) return false;
  return new URL(origin).host === host;
}

/**
 * `POST /budzet/paragon`: one receipt photo or PDF in, expense form values out (JSON).
 * Order: same origin (403), session (401), declared body size before reading it (413), then
 * the checks of `readReceiptForForm`. Provider errors never reach the response.
 */
export async function handleReceiptPost(request: Request, dependencies: ReceiptHttpDependencies): Promise<Response> {
  if (!sameOrigin(request.headers)) return json({ ok: false, error: "Odśwież stronę i spróbuj ponownie." }, 403);
  const userId = await dependencies.userId(request.headers);
  if (!userId) return json({ ok: false, error: receiptSessionExpired }, 401);

  const length = request.headers.get("content-length");
  if (!length || !/^\d+$/.test(length) || Number(length) > receiptMaxRequestBytes) {
    return json({ ok: false, error: `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.` }, 413);
  }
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
