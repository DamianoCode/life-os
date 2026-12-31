import { NextResponse, type NextRequest } from "next/server";
import { offlineWorkerEnabled, workerOffPath, workerPath } from "./lib/offline-worker";
import { parseTheme, themeCookie, themeCookieOptions } from "./lib/theme";
import { contentSecurityPolicy, servedOverHttps, strictTransportSecurity } from "./lib/security-headers";

/**
 * Security headers, the service worker's off switch and the life of the theme cookie; every page and action checks the session itself. The policy
 * also goes into the request, where Next.js reads the nonce and puts it on its scripts. That works only in pages rendered
 * per request, which the root layout makes sure of.
 */
export function proxy(request: NextRequest) {
  const https = servedOverHttps(process.env.BETTER_AUTH_URL, process.env.NODE_ENV === "production");
  const policy = contentSecurityPolicy({
    nonce: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64"),
    dev: process.env.NODE_ENV === "development",
    https,
  });
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const url = request.nextUrl.clone();
  // The off switch works without a new build and reaches browsers that already have the worker.
  const switchedOff = url.pathname === workerPath && !offlineWorkerEnabled();
  if (switchedOff) url.pathname = workerOffPath;
  const response = switchedOff ? NextResponse.rewrite(url, { request: { headers } }) : NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  // A page opened by a person starts the cookie's 400 days again. Never with a `POST`: that may be choosing another theme.
  const theme = parseTheme(request.cookies.get(themeCookie)?.value);
  if (theme && request.method === "GET" && request.headers.get("Sec-Fetch-Dest") === "document") {
    response.cookies.set(themeCookie, theme, themeCookieOptions(https));
  }
  if (https) response.headers.set("Strict-Transport-Security", strictTransportSecurity);
  return response;
}

export const config = {
  // Every page. Left out: static files and Route Handlers, which return no HTML; the proxy would also hold their uploads
  // in memory a second time. A forgotten one only gets headers it does not need.
  matcher: [
    "/((?!_next/|api/|fonts/|ikony/|kalendarz/ics/|budzet/paragon$|konto/eksport$|zakupy/paragon$|zakupy/zmiany$|dodaj/rozpoznaj$|dodaj/zapis$|szukaj/wyniki$|przepisy/udostepnij$|przepisy/zdjecie/[^/]+/[^/]+$|przepisy/[^/]+/podglad$|przepisy/import/fragment$|przepisy/import/link$|przepisy/import/zapis$|powiadomienia/subskrypcja$|powiadomienia/zrobione$|powiadomienia/otworz$|zdrowie$|zdrowie/proces$|manifest\\.webmanifest$|icon$|apple-icon$).*)",
  ],
};
