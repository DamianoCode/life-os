import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  logging: {
    // `next dev` logs every request's full address; the ICS feed's holds its secret token.
    incomingRequests: { ignore: [/\/kalendarz\/ics\//] },
  },
};

export default nextConfig;
