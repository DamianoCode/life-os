import type { AiProvider, AiResult } from "../../ai/provider";
import { cookbookMaxOutputTokens, cookbookRequestTimeoutMs } from "./limits";
import { cookbookOutputSchema, cookbookSystemPrompt, cookbookUserPrompt } from "./prompt";

/** Reads recipes from one fragment's text (with page markers). Throws `AiError`; never stores the text. */
export interface CookbookExtractor {
  readonly provider: string;
  readonly model: string;
  extract(fragment: string, signal?: AbortSignal): Promise<AiResult>;
}

/**
 * The cookbook prompt, schema and limits on top of the shared AI provider. `effort: "low"`: copying
 * lines needs little reasoning, and Anthropic's thinking counts in the output limit.
 */
export function cookbookExtractor(ai: AiProvider, options: { timeoutMs?: number } = {}): CookbookExtractor {
  const timeoutMs = options.timeoutMs ?? cookbookRequestTimeoutMs;
  const maxOutputTokens = cookbookMaxOutputTokens[ai.provider];
  return {
    provider: ai.provider,
    model: ai.model,
    extract(fragment, signal) {
      return ai.generate({
        system: cookbookSystemPrompt,
        text: cookbookUserPrompt(fragment),
        output: { name: "cookbook_recipes", schema: cookbookOutputSchema },
        timeoutMs,
        maxOutputTokens,
        effort: "low",
        signal,
      });
    },
  };
}
