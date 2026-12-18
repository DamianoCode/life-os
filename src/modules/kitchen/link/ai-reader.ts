import type { AiProvider, AiUsage } from "../../ai/provider";
import type { AiLimitDecision } from "../../ai/rate-limit";
import {
  applyShoppingNames, linkNamesInput, linkNamesOutputSchema, linkNamesSystemPrompt, linkNamesUserPrompt, linkPageOutputSchema,
  linkPageSystemPrompt, linkPageUserPrompt, normalizeLinkPageAnswer,
} from "./ai";
import {
  linkAiNamesMaxOutputTokens, linkAiNamesTimeoutMs, linkAiPageMaxOutputTokens, linkAiPageTimeoutMs,
} from "./limits";
import { mainPageText, pageTitleHint } from "./page-text";
import type { LinkRecipeDraft, LinkRecipeRead } from "./types";

/**
 * "Przepis z linku" with AI, as the request uses it. Both calls throw `AiError`; neither stores nor logs
 * what it sends. `limits` counts the AI requests (separate from the link limit and from other features).
 */
export type LinkAi = {
  readonly provider: string;
  readonly model: string;
  limits: { take(userId: string): AiLimitDecision };
  /** The page read by AI: its main text and title go to the model. `read: null` when it finds no recipe. */
  readPage(html: string, signal?: AbortSignal): Promise<{ read: LinkRecipeRead | null; usage: AiUsage | null }>;
  /** Shopping names for a recipe's ingredients: only their names go to the model. `recipe: null` when the answer does not fit. */
  shoppingNames(recipe: LinkRecipeDraft, signal?: AbortSignal): Promise<{ recipe: LinkRecipeDraft | null; usage: AiUsage | null }>;
};

/** What the page request sends (the system prompt aside); also printed by `pnpm run link:try` without a provider. */
export function linkPageRequestText(html: string) {
  const text = mainPageText(html);
  const titleHint = pageTitleHint(html);
  return { text, titleHint, prompt: linkPageUserPrompt(text, titleHint) };
}

/**
 * The link prompts, schemas and limits on top of the shared AI provider. `effort: "low"`: copying lines
 * needs little reasoning, and Anthropic's thinking counts in the output limit.
 */
export function createLinkAi(ai: AiProvider, limits: LinkAi["limits"]): LinkAi {
  return {
    provider: ai.provider,
    model: ai.model,
    limits,
    async readPage(html, signal) {
      const { text, prompt } = linkPageRequestText(html);
      // A page without text (only images, or a script that builds it in the browser) is not worth a request.
      if (!text.trim()) return { read: null, usage: null };
      const result = await ai.generate({
        system: linkPageSystemPrompt,
        text: prompt,
        output: { name: "recipe_from_page", schema: linkPageOutputSchema },
        timeoutMs: linkAiPageTimeoutMs,
        maxOutputTokens: linkAiPageMaxOutputTokens[ai.provider],
        effort: "low",
        signal,
      });
      return { read: normalizeLinkPageAnswer(result.raw), usage: result.usage };
    },
    async shoppingNames(recipe, signal) {
      const names = linkNamesInput(recipe);
      if (names.length === 0) return { recipe, usage: null };
      const result = await ai.generate({
        system: linkNamesSystemPrompt,
        text: linkNamesUserPrompt(names),
        output: { name: "recipe_shopping_names", schema: linkNamesOutputSchema },
        timeoutMs: linkAiNamesTimeoutMs,
        maxOutputTokens: linkAiNamesMaxOutputTokens[ai.provider],
        effort: "low",
        signal,
      });
      return { recipe: applyShoppingNames(recipe, result.raw), usage: result.usage };
    },
  };
}
