import type { AiProvider, AiUsage } from "../ai/provider";
import { captureOutputSchema, captureSystemPrompt, captureUserPrompt, normalizeCaptureAnswer, type AiProposal } from "./ai";
import { captureAiTimeoutMs, captureMaxOutputTokens } from "./limits";
import type { CaptureContext } from "./types";

/** One paid call. Throws `AiError`; neither stores nor logs what it sends. */
export async function readCaptureByAi(
  ai: AiProvider, text: string, context: Pick<CaptureContext, "today" | "now" | "household">, signal?: AbortSignal,
): Promise<{ proposals: AiProposal[]; usage: AiUsage | null }> {
  const { raw, usage } = await ai.generate({
    system: captureSystemPrompt,
    text: captureUserPrompt(text, context),
    output: { name: "capture_entries", schema: captureOutputSchema },
    timeoutMs: captureAiTimeoutMs,
    maxOutputTokens: captureMaxOutputTokens[ai.provider],
    effort: "low",
    signal,
  });
  return { proposals: normalizeCaptureAnswer(raw, context), usage };
}
