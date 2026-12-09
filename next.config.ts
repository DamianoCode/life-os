import type { NextConfig } from "next";
import { receiptMaxBytes } from "./src/modules/budget/receipt/limits";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // A receipt photo or PDF (up to `receiptMaxBytes`) goes to a Server Action as multipart form data.
      // The default limit is 1 MB; 64 KiB covers boundaries, part headers and the other form fields.
      bodySizeLimit: receiptMaxBytes + 64 * 1024,
    },
  },
};

export default nextConfig;
