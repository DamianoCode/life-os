import { z } from "zod";
import { guardPost, noStoreJson } from "../../lib/guarded-post";
import { timeInWarsaw, todayInWarsaw } from "../../lib/warsaw-date";
import { AiError } from "../ai/errors";
import type { AiProvider } from "../ai/provider";
import type { AiLimitDecision } from "../ai/rate-limit";
import { readCaptureByAi } from "./ai-reader";
import { captureReadMaxBytes } from "./limits";
import type { CaptureReadResponse } from "./protocol";
import { captureTextMaxLength } from "./types";

export type CaptureReadDependencies = {
  /** Signed-in user of the request, or `null`. */
  userId: (headers: Headers) => Promise<string | null>;
  /** The configured provider, or `null` when AI is off. */
  provider: () => AiProvider | null;
  limits: { take(userId: string): AiLimitDecision };
  now?: () => Date;
  /** Server log; gets only error codes and counts, never the text. */
  log?: (line: string) => void;
};

const bodySchema = z.strictObject({ text: z.string().trim().min(1).max(captureTextMaxLength), household: z.boolean() });

const json = (body: CaptureReadResponse, status: number, headers?: Record<string, string>) => noStoreJson(body, status, headers);

/**
 * `POST /dodaj/rozpoznaj`: the text in, proposals out. Saves nothing. Order: same origin (403), session (401), declared
 * size (413), JSON (400), AI configured (503), limits (429), then one paid call: 502 when it fails, 504 when it takes too
 * long. The screen has the rules' reading for every one of these, so the messages only say why it shows that one.
 */
export async function handleCaptureReadPost(request: Request, dependencies: CaptureReadDependencies): Promise<Response> {
  const guard = await guardPost(request, { userId: dependencies.userId, maxBytes: captureReadMaxBytes, tooLarge: "Tekst jest za długi." });
  if (!guard.ok) return guard.response;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ ok: false, error: "Nieprawidłowy tekst." }, 400);
  const ai = dependencies.provider();
  if (!ai) return json({ ok: false, error: "Odczyt przez AI jest wyłączony." }, 503);
  const limit = dependencies.limits.take(guard.userId);
  if (!limit.allowed) return json({ ok: false, error: limit.error }, 429, { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) });

  const log = dependencies.log ?? console.warn;
  const now = dependencies.now?.() ?? new Date();
  try {
    const { proposals } = await readCaptureByAi(ai, body.data.text, {
      today: todayInWarsaw(now), now: timeInWarsaw(now), household: body.data.household,
    }, request.signal);
    return json({ ok: true, proposals }, 200);
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    if (error.code !== "cancelled") log(`[dodaj] odczyt przez AI: ${error.code}${error.detail ? ` (${error.detail})` : ""}`);
    return json({ ok: false, error: error.code === "timeout" ? "AI odpowiadało za długo." : "AI nie odpowiedziało." }, error.code === "timeout" ? 504 : 502);
  }
}
