import { sharedLinkRedirect } from "@/modules/kitchen/link/shared";

/**
 * Web Share Target (`share_target` in `src/app/manifest.ts`): the phone's "Udostępnij → Life OS" opens this address
 * with `title`, `text` and `url`. It only picks the link and sends the person on to "Nowy przepis" (303, relative
 * `Location`, so the host behind a proxy does not matter). It opens no page and asks no AI; signing in, the
 * household and reading the link are "Nowy przepis"'s job.
 */
export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const location = sharedLinkRedirect({ title: query.get("title"), text: query.get("text"), url: query.get("url") });
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
