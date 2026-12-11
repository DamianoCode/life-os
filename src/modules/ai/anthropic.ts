import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { abortError, AiError } from "./errors";
import {
  base64, parseJsonOutput, requestText, startCall, tokenCount, type AiFile, type AiProvider, type AiRequest, type AiResult, type AiUsage,
} from "./provider";

/** Owner's choice: the cheapest current model; `AI_MODEL` can pick claude-sonnet-5-5 or claude-opus-5-5. */
export const defaultAnthropicModel = "claude-haiku-5-5";
/** Documents go straight to Anthropic, never to a gateway inherited from ANTHROPIC_BASE_URL. */
const anthropicBaseUrl = "https://api.anthropic.com";

type Options = {
  apiKey: string;
  model?: string;
  /** Tests only: a stubbed transport. */
  fetch?: typeof fetch;
};

function fileBlock(file: AiFile): Anthropic.ContentBlockParam {
  const data = base64(file.bytes);
  if (file.mediaType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  return { type: "image", source: { type: "base64", media_type: file.mediaType, data } };
}

function userContent(request: AiRequest): Anthropic.ContentBlockParam[] {
  const blocks: Anthropic.ContentBlockParam[] = [];
  if (request.file) blocks.push(fileBlock(request.file));
  const text = requestText(request);
  if (text) blocks.push({ type: "text", text });
  return blocks;
}

/**
 * The SDK types the answer but does not check it at runtime, so the fields we use are checked here:
 * a malformed HTTP 200 body becomes `invalid_response`, never a TypeError.
 */
const messageSchema = z.object({
  stop_reason: z.string().nullish(),
  content: z.array(z.object({ type: z.string(), text: z.unknown().optional() })).optional(),
  usage: z.record(z.string(), z.unknown()).nullish(),
});

/** Input counts all input tokens: with prompt caching, also those written to and read from the cache. */
function usageOf(usage: Record<string, unknown> | null | undefined): AiUsage | null {
  if (!usage) return null;
  const input = [usage.input_tokens, usage.cache_creation_input_tokens, usage.cache_read_input_tokens].map(tokenCount);
  return {
    inputTokens: input[0] === null ? null : input.reduce<number>((sum, count) => sum + (count ?? 0), 0),
    outputTokens: tokenCount(usage.output_tokens),
  };
}

const tooLongBody = z.object({
  error: z.object({ type: z.literal("invalid_request_error"), message: z.string().regex(/^prompt is too long\b/i) }),
});
const promptTooLong = (body: unknown) => tooLongBody.safeParse(body).success;

function mapSdkError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return abortError(true);
  if (error instanceof Anthropic.AuthenticationError) return new AiError("provider", "HTTP 401 (authentication)");
  if (error instanceof Anthropic.RateLimitError) return new AiError("provider", "HTTP 429 (rate limit)");
  if (error instanceof Anthropic.BadRequestError) {
    // Input over the context window is an HTTP 400 "invalid_request_error" whose message starts with
    // "prompt is too long". The message is matched, never copied: it may echo the request.
    if (promptTooLong(error.error)) return new AiError("input_too_long", "HTTP 400 (prompt is too long)");
    return new AiError("provider", "HTTP 400 (bad request)");
  }
  if (error instanceof Anthropic.APIConnectionError) return new AiError("provider", "connection error");
  if (error instanceof Anthropic.APIError) return new AiError("provider", `HTTP ${error.status ?? "?"}`);
  return new AiError("provider", error instanceof Error ? error.name : "unknown error");
}

/**
 * Anthropic Messages API via the official SDK. Thinking is adaptive and on by default, so a request
 * may only lower `effort`; the answer is constrained with structured outputs (`output_config.format`).
 */
export function createAnthropicProvider(options: Options): AiProvider {
  const model = options.model || defaultAnthropicModel;
  const client = new Anthropic({
    apiKey: options.apiKey,
    baseURL: anthropicBaseUrl,
    // Every retry re-sends and re-bills the whole request.
    maxRetries: 0,
    // ANTHROPIC_LOG=debug would print the base64 file and the raw response.
    logLevel: "off",
    fetch: options.fetch,
  });

  return {
    provider: "anthropic",
    model,
    pdf: true,
    async generate(request): Promise<AiResult> {
      // The SDK timeout stops at the response headers; this deadline also covers reading the body.
      const call = startCall(request);
      let message: unknown;
      try {
        message = await client.messages.create({
          model,
          max_tokens: request.maxOutputTokens,
          system: request.system,
          output_config: {
            ...(request.effort ? { effort: request.effort } : {}),
            format: { type: "json_schema", schema: { ...request.output.schema } },
          },
          messages: [{ role: "user", content: userContent(request) }],
        // An explicit timeout also keeps the SDK from refusing a large non-streaming `max_tokens`.
        }, { signal: call.signal, timeout: request.timeoutMs });
      } catch (error) {
        throw call.aborted() ?? mapSdkError(error);
      }
      const parsed = messageSchema.safeParse(message);
      if (!parsed.success) throw new AiError("invalid_response", "unexpected response shape");
      const { stop_reason: stopReason, content, usage } = parsed.data;
      // Checked before the content: a refused or cut answer has no usable text.
      if (stopReason === "refusal") throw new AiError("refused", "stop_reason refusal");
      if (stopReason === "max_tokens") throw new AiError("output_too_long", "stop_reason max_tokens", usageOf(usage));
      if (stopReason === "model_context_window_exceeded") throw new AiError("input_too_long", "stop_reason model_context_window_exceeded");
      const text = content?.find((block) => block.type === "text");
      if (!text || typeof text.text !== "string") throw new AiError("invalid_response", "no text block");
      return { raw: parseJsonOutput(text.text), usage: usageOf(usage) };
    },
  };
}
