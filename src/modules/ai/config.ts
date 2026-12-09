import { createAnthropicProvider, defaultAnthropicModel } from "./anthropic";
import { createOpenAiCompatibleProvider, openRouterBaseUrl } from "./openai-compatible";
import type { AiProvider } from "./provider";

export const aiProviders = ["openrouter", "openai-compatible", "anthropic"] as const;
export type AiProviderName = (typeof aiProviders)[number];

type Env = Record<string, string | undefined>;

export type AiConfig =
  | { enabled: false; reason: string | null }
  | { enabled: true; provider: "anthropic"; model: string; apiKey: string }
  | { enabled: true; provider: "openrouter"; model: string; apiKey: string; baseUrl: string }
  | { enabled: true; provider: "openai-compatible"; model: string; apiKey: string | undefined; baseUrl: string };

const value = (env: Env, name: string) => env[name]?.trim() || undefined;

/** Only a plain http(s) address: no query, fragment or credentials (those would end up in every request URL). */
function validBaseUrl(raw: string | undefined): raw is string {
  if (!raw || !URL.canParse(raw) || /[?#]/.test(raw)) return false;
  const url = new URL(raw);
  return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
}

/**
 * Reads the optional `AI_*` variables, one provider for every AI feature. Nothing here is required:
 * an empty `AI_PROVIDER` turns AI off, and an incomplete setup turns it off with a reason.
 * The reason never contains the API key or the base URL.
 */
export function readAiConfig(env: Env = process.env): AiConfig {
  const provider = value(env, "AI_PROVIDER");
  if (!provider) return { enabled: false, reason: null };
  if (!(aiProviders as readonly string[]).includes(provider)) {
    return { enabled: false, reason: `AI_PROVIDER ma nieznaną wartość. Dozwolone: ${aiProviders.join(", ")}.` };
  }
  const apiKey = value(env, "AI_API_KEY");
  const model = value(env, "AI_MODEL");

  switch (provider as AiProviderName) {
    case "anthropic":
      if (!apiKey) return { enabled: false, reason: "AI_PROVIDER=anthropic wymaga AI_API_KEY." };
      return { enabled: true, provider: "anthropic", model: model ?? defaultAnthropicModel, apiKey };
    case "openrouter":
      if (!model) return { enabled: false, reason: "AI_PROVIDER=openrouter wymaga AI_MODEL." };
      if (!apiKey) return { enabled: false, reason: "AI_PROVIDER=openrouter wymaga AI_API_KEY." };
      return { enabled: true, provider: "openrouter", model, apiKey, baseUrl: openRouterBaseUrl };
    case "openai-compatible": {
      if (!model) return { enabled: false, reason: "AI_PROVIDER=openai-compatible wymaga AI_MODEL." };
      const baseUrl = value(env, "AI_BASE_URL");
      if (!validBaseUrl(baseUrl)) {
        return {
          enabled: false,
          reason: "AI_PROVIDER=openai-compatible wymaga AI_BASE_URL: adres http lub https bez parametrów, fragmentu i danych logowania.",
        };
      }
      return { enabled: true, provider: "openai-compatible", model, apiKey, baseUrl };
    }
  }
}

let reportedReason: string | null = null;

/** Reads the config and logs a misconfiguration once per distinct reason. */
function loadAiConfig(env: Env): AiConfig {
  const config = readAiConfig(env);
  if (!config.enabled && config.reason && config.reason !== reportedReason) {
    reportedReason = config.reason;
    console.warn(`[dostawca AI] Funkcje AI wyłączone: ${config.reason}`);
  }
  return config;
}

/** Whether an AI provider is configured. Logs a misconfiguration once. */
export function aiEnabled(env: Env = process.env): boolean {
  return loadAiConfig(env).enabled;
}

/** Whether the configured provider reads PDF files; `false` when AI is off. */
export function aiPdfSupported(env: Env = process.env): boolean {
  const config = loadAiConfig(env);
  // The generic Chat Completions adapter sends only images (see openai-compatible.ts).
  return config.enabled && config.provider !== "openai-compatible";
}

/** The configured provider, or `null` when AI is off. */
export function createAiProvider(env: Env = process.env): AiProvider | null {
  const config = loadAiConfig(env);
  if (!config.enabled) return null;
  if (config.provider === "anthropic") return createAnthropicProvider({ apiKey: config.apiKey, model: config.model });
  return createOpenAiCompatibleProvider({
    baseUrl: config.baseUrl,
    model: config.model,
    apiKey: config.apiKey,
    openRouter: config.provider === "openrouter",
  });
}
