import { auth } from "@/lib/auth";
import { createRateLimiter } from "@/lib/rate-limit";
import { withAccountExport } from "@/modules/account/export";
import { writeExportFile } from "@/modules/account/export-file";
import { exportLimits, handleExportPost } from "@/modules/account/export-http";
import { jsonPieces } from "@/modules/account/export-json";

const limiter = createRateLimiter(exportLimits);

/** "Pobierz moje dane": one JSON file with everything the signed-in person may read. */
export async function POST(request: Request) {
  return handleExportPost(request, {
    user: async (headers) => (await auth.api.getSession({ headers }))?.user ?? null,
    build: async (user, headers) => {
      const households = await auth.api.listOrganizations({ headers });
      return writeExportFile((write) => withAccountExport(user, households, async (data) => {
        for await (const piece of jsonPieces(data)) await write(piece);
      }));
    },
    limiter,
  });
}
