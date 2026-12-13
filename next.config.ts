import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image runs the standalone server (Dockerfile, docs/wdrozenie.md). Local runs, CI and Playwright keep
  // `next start`, which does not support standalone output.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  logging: {
    // `next dev` logs every request's full address; the ICS feed's holds its secret token.
    incomingRequests: { ignore: [/\/kalendarz\/ics\//] },
  },
};

export default nextConfig;
