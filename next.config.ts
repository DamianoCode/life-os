import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image runs the standalone server (Dockerfile, docs/wdrozenie.md). Local runs, CI and Playwright keep
  // `next start`, which does not support standalone output.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  logging: {
    // `next dev` logs every request's full address; the ICS feed's holds its secret token.
    incomingRequests: { ignore: [/\/kalendarz\/ics\//] },
    // `next dev` also logs every Server Action's arguments: sign-up secrets from e-mailed links and passwords.
    serverFunctions: false,
  },
};

export default nextConfig;
