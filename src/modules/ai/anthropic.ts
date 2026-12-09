import Anthropic from "@anthropic-ai/sdk";
import { AiError, aiTimeoutError } from "./errors";
import { base64, parseJsonOutput, type AiFile, type AiProvider, type AiRequest, type AiResult } from "./provider";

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
  if (request.text) blocks.push({ type: "text", text: request.text });
  return blocks;
}

function mapSdkError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return aiTimeoutError();
  if (error instanceof Anthropic.AuthenticationError) return new AiError("provider", "HTTP 401 (authentication)");
  if (error instanceof Anthropic.RateLimitError) return new AiError("provider", "HTTP 429 (rate limit)");
  if (error instanceof Anthropic.BadRequestError) return new AiError("provider", "HTTP 400 (bad request)");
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
      const deadline = AbortSignal.timeout(request.timeoutMs);
      let message: Anthropic.Message;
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
        }, { signal: deadline, timeout: request.timeoutMs });
      } catch (error) {
        throw deadline.aborted ? aiTimeoutError() : mapSdkError(error);
      }
      if (message.stop_reason === "refusal") throw new AiError("refused", "stop_reason refusal");
      if (message.stop_reason === "max_tokens") throw new AiError("invalid_response", "stop_reason max_tokens");
      const text = message.content.find((block) => block.type === "text");
      if (!text || text.type !== "text") throw new AiError("invalid_response", "no text block");
      return {
        raw: parseJsonOutput(text.text),
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      };
    },
  };
}
