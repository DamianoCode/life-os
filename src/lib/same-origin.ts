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
