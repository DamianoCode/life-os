import { AiError, type AiErrorCode } from "../../ai/errors";
import type { AiUsage } from "../../ai/provider";
import { fragmentText, type CookbookPage } from "./chunks";
import { createCookbookExtractor } from "./config";
import { cookbookErrorMessage } from "./errors";
import type { CookbookExtractor } from "./extractor";
import { normalizeCookbookFragment, type CookbookRecipeDraft } from "./normalize";

export type CookbookFragmentRead =
  | { ok: true; recipes: CookbookRecipeDraft[]; warnings: string[]; usage: AiUsage | null }
  | { ok: false; code: AiErrorCode; error: string };

type Dependencies = {
  extractor?: CookbookExtractor | null;
  signal?: AbortSignal;
  /** For the server log only, e.g. the household id. */
  logContext?: string;
};

/**
 * Reads the recipes of one fragment (pages already checked). The text goes only to the configured
 * provider and is not stored. Returns a Polish message instead of throwing.
 */
export async function readCookbookFragment(pages: readonly CookbookPage[], dependencies: Dependencies = {}): Promise<CookbookFragmentRead> {
  const extractor = dependencies.extractor === undefined ? createCookbookExtractor() : dependencies.extractor;
  if (!extractor) return { ok: false, code: "provider", error: "Import przepisów z książek jest wyłączony." };
  try {
    const result = await extractor.extract(fragmentText(pages), dependencies.signal);
    const draft = normalizeCookbookFragment(result.raw, pages.map(({ page }) => page));
    return { ok: true, ...draft, usage: result.usage };
  } catch (error) {
    const failure = error instanceof AiError ? error : new AiError("provider", "unexpected error");
    // Only our own code and detail: no book text, response body or API key.
    console.warn(
      `[import książek] ${extractor.provider}/${extractor.model}${dependencies.logContext ? ` ${dependencies.logContext}` : ""}: ${failure.code}${failure.detail ? ` (${failure.detail})` : ""}`,
    );
    return { ok: false, code: failure.code, error: cookbookErrorMessage(failure) };
  }
}
