import Anthropic from "@anthropic-ai/sdk";
import { parseProviderJson, receiptOutputSchema } from "./draft";
import { ReceiptError, receiptTimeoutError } from "./errors";
import { base64, type ExtractionResult, type ReceiptExtractor } from "./extractor";
import { receiptRequestTimeoutMs, type CheckedReceiptFile } from "./limits";
import { receiptSystemPrompt, receiptUserPrompt } from "./prompt";

/** Owner's choice: the cheapest current model; `RECEIPT_MODEL` can pick claude-sonnet-5-5 or claude-opus-5-5. */
export const defaultAnthropicModel = "claude-haiku-5-5";
/** Documents go straight to Anthropic, never to a gateway inherited from ANTHROPIC_BASE_URL. */
const anthropicBaseUrl = "https://api.anthropic.com";

type Options = {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  /** Tests only: a stubbed transport. */
  fetch?: typeof fetch;
};

function fileBlock(file: CheckedReceiptFile): Anthropic.ContentBlockParam {
  const data = base64(file.bytes);
  if (file.mediaType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  return { type: "image", source: { type: "base64", media_type: file.mediaType, data } };
}

function mapSdkError(error: unknown): ReceiptError {
  if (error instanceof ReceiptError) return error;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return receiptTimeoutError();
  if (error instanceof Anthropic.AuthenticationError) return new ReceiptError("provider", undefined, "HTTP 401 (authentication)");
  if (error instanceof Anthropic.RateLimitError) return new ReceiptError("provider", undefined, "HTTP 429 (rate limit)");
  if (error instanceof Anthropic.BadRequestError) return new ReceiptError("provider", undefined, "HTTP 400 (bad request)");
  if (error instanceof Anthropic.APIConnectionError) return new ReceiptError("provider", undefined, "connection error");
  if (error instanceof Anthropic.APIError) return new ReceiptError("provider", undefined, `HTTP ${error.status ?? "?"}`);
  return new ReceiptError("provider", undefined, error instanceof Error ? error.name : "unknown error");
}

/**
 * Anthropic Messages API via the official SDK. Thinking is adaptive and on by default, so the
 * request only lowers `effort`; the answer is constrained with structured outputs (`output_config.format`).
 */
export function createAnthropicExtractor(options: Options): ReceiptExtractor {
  const model = options.model || defaultAnthropicModel;
  const timeoutMs = options.timeoutMs ?? receiptRequestTimeoutMs;
  const client = new Anthropic({
    apiKey: options.apiKey,
    baseURL: anthropicBaseUrl,
    timeout: timeoutMs,
    // Every retry re-sends and re-bills the whole document.
    maxRetries: 0,
    // ANTHROPIC_LOG=debug would print the base64 file and the raw response.
    logLevel: "off",
    fetch: options.fetch,
  });

  return {
    provider: "anthropic",
    model,
    async extract(file): Promise<ExtractionResult> {
      // The SDK timeout stops at the response headers; this deadline also covers reading the body.
      const deadline = AbortSignal.timeout(timeoutMs);
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model,
          max_tokens: 4096,
          system: receiptSystemPrompt,
          output_config: { effort: "low", format: { type: "json_schema", schema: receiptOutputSchema } },
          messages: [{ role: "user", content: [fileBlock(file), { type: "text", text: receiptUserPrompt }] }],
        }, { signal: deadline });
      } catch (error) {
        throw deadline.aborted ? receiptTimeoutError() : mapSdkError(error);
      }
      if (message.stop_reason === "refusal") throw new ReceiptError("refused", undefined, "stop_reason refusal");
      if (message.stop_reason === "max_tokens") throw new ReceiptError("invalid_response", undefined, "stop_reason max_tokens");
      const text = message.content.find((block) => block.type === "text");
      if (!text || text.type !== "text") throw new ReceiptError("invalid_response", undefined, "no text block");
      return {
        raw: parseProviderJson(text.text),
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      };
    },
  };
}
