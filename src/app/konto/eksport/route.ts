import { auth } from "@/lib/auth";
import { createRateLimiter } from "@/lib/rate-limit";
import { buildAccountExport } from "@/modules/account/export";
import { exportLimits, handleExportPost } from "@/modules/account/export-http";

const limiter = createRateLimiter(exportLimits);

/** "Pobierz moje dane": one JSON file with everything the signed-in person may read. */
export async function POST(request: Request) {
  return handleExportPost(request, {
    user: async (headers) => (await auth.api.getSession({ headers }))?.user ?? null,
    build: async (user, headers) => buildAccountExport(user, await auth.api.listOrganizations({ headers })),
    limiter,
  });
}
