/**
 * Security headers. The constant ones are set in `next.config.ts` for every response; the Content Security Policy (with
 * its per-request nonce) and HSTS come from `src/proxy.ts`. Reasons and trade-offs: docs/rozwoj.md, "Nagłówki bezpieczeństwa".
 */

/** Browser features the app does not use are off; the camera stays available to its own pages only (receipt photos). */
const permissionsPolicy = "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()";

export const constantHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites never learn the instance's address. Pages with a secret in theirs set `no-referrer` in their metadata.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: permissionsPolicy },
  // `frame-ancestors` for responses the proxy skips and for browsers without it.
  { key: "X-Frame-Options", value: "DENY" },
];

/**
 * Routes that answer with `no-referrer` themselves. Next.js keeps a header from the config over the same one from a
 * Route Handler, so the general `Referrer-Policy` above would weaken theirs without this.
 */
export const noReferrerSources = ["/kalendarz/ics/:path*", "/przepisy/udostepnij"];

export function contentSecurityPolicy({ nonce, dev, https }: { nonce: string; dev: boolean; https: boolean }): string {
  return [
    "default-src 'self'",
    // `next dev` needs eval for React's error stacks.
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    // Bar widths and positions are `style` attributes, which a nonce cannot allow.
    "style-src 'self' 'unsafe-inline'",
    // blob: a chosen receipt photo, measured before it is shrunk.
    "img-src 'self' blob:",
    "font-src 'self'",
    // The dev server's live reload is a WebSocket, which older Safari does not count as 'self'.
    `connect-src 'self'${dev ? " ws:" : ""}`,
    // The PDF.js worker and the service worker (public/sw.js).
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    // Never over plain HTTP: Safari would upgrade http://localhost too.
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** One year, for this host only: other subdomains may belong to other applications. */
export const strictTransportSecurity = "max-age=31536000";

/** Whether the instance is served over HTTPS: its public address says so (`BETTER_AUTH_URL`, read when it runs). */
export function servedOverHttps(publicUrl: string | undefined, production: boolean): boolean {
  return production && publicUrl !== undefined && /^https:\/\//i.test(publicUrl);
}
