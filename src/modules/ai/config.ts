import { createAnthropicProvider, defaultAnthropicModel } from "./anthropic";
import { createOpenAiCompatibleProvider, openRouterBaseUrl } from "./openai-compatible";
import { aiProviderNames, type AiProvider, type AiProviderName } from "./provider";

/** Names used before the shared AI provider (receipts only). Not read as aliases: they only explain why AI is off. */
const legacyVariables = ["RECEIPT_PROVIDER", "RECEIPT_MODEL", "RECEIPT_API_KEY", "RECEIPT_BASE_URL"] as const;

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
  if (!provider) {
    if (!legacyVariables.some((name) => value(env, name))) return { enabled: false, reason: null };
    return {
      enabled: false,
      reason: "Zmień RECEIPT_PROVIDER, RECEIPT_MODEL, RECEIPT_API_KEY i RECEIPT_BASE_URL na AI_PROVIDER, AI_MODEL, AI_API_KEY i AI_BASE_URL (docs/rozwoj.md, „Dostawca AI”).",
    };
  }
  if (!(aiProviderNames as readonly string[]).includes(provider)) {
    return { enabled: false, reason: `AI_PROVIDER ma nieznaną wartość. Dozwolone: ${aiProviderNames.join(", ")}.` };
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

/** Whether the configured provider reads PDF files (its adapter's `pdf`); `false` when AI is off. */
export function aiPdfSupported(env: Env = process.env): boolean {
  return createAiProvider(env)?.pdf ?? false;
}
