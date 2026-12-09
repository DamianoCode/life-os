import { createAnthropicExtractor, defaultAnthropicModel } from "./anthropic";
import type { ReceiptExtractor } from "./extractor";
import { createOpenAiCompatibleExtractor, openRouterBaseUrl } from "./openai-compatible";

export const receiptProviders = ["openrouter", "openai-compatible", "anthropic"] as const;
export type ReceiptProvider = (typeof receiptProviders)[number];

type Env = Record<string, string | undefined>;

export type ReceiptConfig =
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
 * Reads the optional `RECEIPT_*` variables. Nothing here is required: an empty
 * `RECEIPT_PROVIDER` turns the feature off, and an incomplete setup turns it off with a reason.
 * The reason never contains the API key or the base URL.
 */
export function readReceiptConfig(env: Env = process.env): ReceiptConfig {
  const provider = value(env, "RECEIPT_PROVIDER");
  if (!provider) return { enabled: false, reason: null };
  if (!(receiptProviders as readonly string[]).includes(provider)) {
    return { enabled: false, reason: `RECEIPT_PROVIDER ma nieznaną wartość. Dozwolone: ${receiptProviders.join(", ")}.` };
  }
  const apiKey = value(env, "RECEIPT_API_KEY");
  const model = value(env, "RECEIPT_MODEL");

  switch (provider as ReceiptProvider) {
    case "anthropic":
      if (!apiKey) return { enabled: false, reason: "RECEIPT_PROVIDER=anthropic wymaga RECEIPT_API_KEY." };
      return { enabled: true, provider: "anthropic", model: model ?? defaultAnthropicModel, apiKey };
    case "openrouter":
      if (!model) return { enabled: false, reason: "RECEIPT_PROVIDER=openrouter wymaga RECEIPT_MODEL." };
      if (!apiKey) return { enabled: false, reason: "RECEIPT_PROVIDER=openrouter wymaga RECEIPT_API_KEY." };
      return { enabled: true, provider: "openrouter", model, apiKey, baseUrl: openRouterBaseUrl };
    case "openai-compatible": {
      if (!model) return { enabled: false, reason: "RECEIPT_PROVIDER=openai-compatible wymaga RECEIPT_MODEL." };
      const baseUrl = value(env, "RECEIPT_BASE_URL");
      if (!validBaseUrl(baseUrl)) {
        return {
          enabled: false,
          reason: "RECEIPT_PROVIDER=openai-compatible wymaga RECEIPT_BASE_URL: adres http lub https bez parametrów, fragmentu i danych logowania.",
        };
      }
      return { enabled: true, provider: "openai-compatible", model, apiKey, baseUrl };
    }
  }
}

let reportedReason: string | null = null;

function reportDisabled(config: ReceiptConfig) {
  if (config.enabled || !config.reason || config.reason === reportedReason) return;
  reportedReason = config.reason;
  console.warn(`[odczyt paragonów] Funkcja wyłączona: ${config.reason}`);
}

/** Whether the UI should offer "Dodaj z paragonu". Logs a misconfiguration once. */
export function receiptExtractionEnabled(env: Env = process.env): boolean {
  const config = readReceiptConfig(env);
  reportDisabled(config);
  return config.enabled;
}

/** The configured provider, or `null` when the feature is off. */
export function createReceiptExtractor(env: Env = process.env): ReceiptExtractor | null {
  const config = readReceiptConfig(env);
  reportDisabled(config);
  if (!config.enabled) return null;
  if (config.provider === "anthropic") return createAnthropicExtractor({ apiKey: config.apiKey, model: config.model });
  return createOpenAiCompatibleExtractor({
    baseUrl: config.baseUrl,
    model: config.model,
    apiKey: config.apiKey,
    openRouter: config.provider === "openrouter",
  });
}

/** What the expense form may offer, or `null` when the feature is off. Never names the provider or model. */
export function receiptFormOptions(env: Env = process.env): { pdf: boolean } | null {
  const config = readReceiptConfig(env);
  reportDisabled(config);
  if (!config.enabled) return null;
  // The generic Chat Completions adapter sends only images (see openai-compatible.ts).
  return { pdf: config.provider !== "openai-compatible" };
}

/** Whether the configured provider reads PDF files. */
export function receiptPdfSupported(env: Env = process.env): boolean {
  return receiptFormOptions(env)?.pdf ?? false;
}
