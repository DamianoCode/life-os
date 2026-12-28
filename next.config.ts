import type { NextConfig } from "next";
import { workerOffPath, workerPath } from "./src/lib/offline-worker";
import { constantHeaders, noReferrerSources } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // The Docker image runs the standalone server (Dockerfile, docs/wdrozenie.md). Local runs, CI and Playwright keep
  // `next start`, which does not support standalone output.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  poweredByHeader: false,
  // Nothing uses `next/image`, but its optimizer answers at `/_next/image` by default, for anyone. This turns it into a 404;
  // icons come from `ImageResponse`, which does not go through it.
  images: { unoptimized: true },
  // The Content Security Policy and HSTS depend on the request and the running instance: src/proxy.ts.
  async headers() {
    return [
      { source: "/:path*", headers: constantHeaders },
      // The browser asks for the worker again on every visit, so a new version or the off switch is not held back.
      ...[workerPath, workerOffPath].map((source) => ({ source, headers: [{ key: "Cache-Control", value: "no-cache" }] })),
      // Later entries win.
      ...noReferrerSources.map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] })),
    ];
  },
  logging: {
    // `next dev` logs every request's full address; the ICS feed's holds its secret token.
    incomingRequests: { ignore: [/\/kalendarz\/ics\//] },
    // `next dev` also logs every Server Action's arguments: sign-up secrets from e-mailed links and passwords.
    serverFunctions: false,
  },
};

export default nextConfig;
