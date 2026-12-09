import { aiEnabled, createAiProvider } from "../../ai/config";
import { cookbookExtractor, type CookbookExtractor } from "./extractor";

type Env = Record<string, string | undefined>;

/** The cookbook import is on whenever the shared AI provider is configured (`AI_*`). */
export function cookbookImportEnabled(env: Env = process.env): boolean {
  return aiEnabled(env);
}

/** The configured provider for cookbooks, or `null` when the feature is off. */
export function createCookbookExtractor(env: Env = process.env): CookbookExtractor | null {
  const ai = createAiProvider(env);
  return ai && cookbookExtractor(ai);
}
