import { z } from "zod";
import { AiError, aiTimeoutError } from "./errors";
import { dataUrl, parseJsonOutput, type AiFile, type AiProvider, type AiRequest, type AiResult } from "./provider";

export const openRouterBaseUrl = "https://openrouter.ai/api/v1";

type Options = {
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Adds OpenRouter routing (ZDR endpoints only, structured outputs required) and native PDF input. */
  openRouter?: boolean;
  fetch?: typeof fetch;
};

const chatCompletionSchema = z.object({
  choices: z.array(z.object({
    finish_reason: z.string().nullish(),
    message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }).nullish(),
  })).min(1),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).nullish(),
});

function filePart(file: AiFile, openRouter: boolean) {
  if (file.mediaType !== "application/pdf") {
    // https://developers.openai.com/api/reference/resources/chat (ChatCompletionContentPartImage)
    return { type: "image_url", image_url: { url: dataUrl(file) } };
  }
  if (!openRouter) throw new AiError("file_unsupported", "PDF on a generic server");
  // https://openrouter.ai/docs/features/multimodal/pdfs
  return { type: "file", file: { filename: "dokument.pdf", file_data: dataUrl(file) } };
}

function userContent(request: AiRequest, openRouter: boolean) {
  const parts: Record<string, unknown>[] = [];
  if (request.text) parts.push({ type: "text", text: request.text });
  if (request.file) parts.push(filePart(request.file, openRouter));
  return parts;
}

/**
 * Chat Completions over plain `fetch`, for any OpenAI-compatible server (e.g. Ollama) and OpenRouter.
 * One request, no retries, aborted after the request's `timeoutMs`.
 */
export function createOpenAiCompatibleProvider(options: Options): AiProvider {
  const openRouter = options.openRouter ?? false;
  const doFetch = options.fetch ?? fetch;
  const endpoint = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  return {
    provider: openRouter ? "openrouter" : "openai-compatible",
    model: options.model,
    // The generic adapter sends only images: Ollama does not take the `file` part.
    pdf: openRouter,
    async generate(request): Promise<AiResult> {
      const body: Record<string, unknown> = {
        model: options.model,
        // `max_tokens` is accepted by OpenRouter and Ollama (`max_completion_tokens` only by OpenRouter).
        max_tokens: request.maxOutputTokens,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: userContent(request, openRouter) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: request.output.name, strict: true, schema: request.output.schema },
        },
      };
      if (openRouter) {
        // https://openrouter.ai/docs/features/provider-routing, https://openrouter.ai/docs/features/zdr
        // `allow_fallbacks` stays at OpenRouter's default (true): another endpoint may answer when the first
        // one fails (we read `zdr` as a routing filter that applies to fallbacks too; the docs do not say so
        // explicitly). The docs price a request by the model that was finally used and say nothing about
        // charging failed attempts (https://openrouter.ai/docs/guides/routing/provider-selection,
        // https://openrouter.ai/docs/guides/routing/model-fallbacks), so it is written out only to make the choice visible.
        body.provider = { zdr: true, require_parameters: true, allow_fallbacks: true };
        // Without an engine OpenRouter falls back to paid OCR (mistral-ocr), which ZDR does not cover.
        if (request.file?.mediaType === "application/pdf") body.plugins = [{ id: "file-parser", pdf: { engine: "native" } }];
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

      // One deadline for the request and for reading the body.
      const deadline = AbortSignal.timeout(request.timeoutMs);
      let payload: unknown;
      try {
        const response = await doFetch(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal: deadline });
        if (!response.ok) throw new AiError("provider", `HTTP ${response.status}`);
        payload = await response.json();
      } catch (error) {
        if (deadline.aborted) throw aiTimeoutError();
        if (error instanceof AiError) throw error;
        if (error instanceof SyntaxError) throw new AiError("invalid_response", "response body is not JSON");
        throw new AiError("provider", `network error (${error instanceof Error ? error.name : "unknown"})`);
      }

      const completion = chatCompletionSchema.safeParse(payload);
      if (!completion.success) throw new AiError("invalid_response", "unexpected response shape");
      const [choice] = completion.data.choices;
      // https://openrouter.ai/docs/api_reference/overview#finish-reason
      if (choice.message?.refusal || choice.finish_reason === "content_filter") {
        throw new AiError("refused", "model refused");
      }
      if (choice.finish_reason === "error") throw new AiError("provider", "finish_reason error");
      if (choice.finish_reason === "length") throw new AiError("invalid_response", "output truncated");
      const content = choice.message?.content;
      if (typeof content !== "string") throw new AiError("invalid_response", "no message content");

      const usage = completion.data.usage
        ? { inputTokens: completion.data.usage.prompt_tokens ?? null, outputTokens: completion.data.usage.completion_tokens ?? null }
        : null;
      return { raw: parseJsonOutput(content), usage };
    },
  };
}
