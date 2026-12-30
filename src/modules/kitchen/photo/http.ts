import { z } from "zod";
import { photoSizes, type PhotoSize } from "./href";

const paramsSchema = z.object({ id: z.uuid(), size: z.enum(photoSizes) });

export type PhotoDeps = {
  userId: (headers: Headers) => Promise<string | null>;
  read: (userId: string, photoId: string, size: PhotoSize) => Promise<Buffer | null>;
};

/**
 * `GET /przepisy/zdjecie/<id>/<duze|male>`. One answer for an unknown id, a stranger, a former member and someone signed
 * out, so an address says nothing about whether the photo exists. The browser may keep the photo for a week without
 * asking: under one id the picture never changes.
 */
export async function handlePhotoGet(request: Request, params: { id: string; size: string }, { userId, read }: PhotoDeps): Promise<Response> {
  const wanted = paramsSchema.safeParse(params);
  const user = wanted.success ? await userId(request.headers) : null;
  const bytes = wanted.success && user ? await read(user, wanted.data.id, wanted.data.size) : null;
  if (!bytes) {
    return new Response("Nie znaleziono.", {
      status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=604800, immutable",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
