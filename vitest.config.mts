import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Server Actions and Route Handlers import with "@/", as Next.js resolves it from tsconfig.json.
export default defineConfig({ resolve: { alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./src/", import.meta.url)) }] } });
