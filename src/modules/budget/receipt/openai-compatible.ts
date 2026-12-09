import { z } from "zod";
import { parseProviderJson, receiptOutputSchema } from "./draft";
import { ReceiptError, receiptTimeoutError } from "./errors";
import { dataUrl, type ExtractionResult, type ReceiptExtractor } from "./extractor";
import { receiptRequestTimeoutMs, type CheckedReceiptFile } from "./limits";
import { receiptSystemPrompt, receiptUserPrompt } from "./prompt";

export const openRouterBaseUrl = "https://openrouter.ai/api/v1";

type Options = {
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Adds OpenRouter routing (ZDR endpoints only, structured outputs required) and native PDF input. */
  openRouter?: boolean;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

const chatCompletionSchema = z.object({
  choices: z.array(z.object({
    finish_reason: z.string().nullish(),
    message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }).nullish(),
  })).min(1),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).nullish(),
});

export const receiptMaxOutputTokens = 2048;

function filePart(file: CheckedReceiptFile, openRouter: boolean) {
  if (file.mediaType !== "application/pdf") {
    // https://developers.openai.com/api/reference/resources/chat (ChatCompletionContentPartImage)
    return { type: "image_url", image_url: { url: dataUrl(file) } };
  }
  if (!openRouter) throw new ReceiptError("pdf_unsupported", "Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.");
  // https://openrouter.ai/docs/features/multimodal/pdfs
  return { type: "file", file: { filename: "dokument.pdf", file_data: dataUrl(file) } };
}

/**
 * Chat Completions over plain `fetch`, for any OpenAI-compatible server (e.g. Ollama) and OpenRouter.
 * One request, no retries, aborted after `timeoutMs`.
 */
export function createOpenAiCompatibleExtractor(options: Options): ReceiptExtractor {
  const openRouter = options.openRouter ?? false;
  const doFetch = options.fetch ?? fetch;
  const endpoint = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const timeoutMs = options.timeoutMs ?? receiptRequestTimeoutMs;

  return {
    provider: openRouter ? "openrouter" : "openai-compatible",
    model: options.model,
    async extract(file): Promise<ExtractionResult> {
      const body: Record<string, unknown> = {
        model: options.model,
        // The draft is a few dozen tokens; the margin covers models that count reasoning in this limit.
        // `max_tokens` is accepted by OpenRouter and Ollama (`max_completion_tokens` only by OpenRouter).
        max_tokens: receiptMaxOutputTokens,
        messages: [
          { role: "system", content: receiptSystemPrompt },
          { role: "user", content: [{ type: "text", text: receiptUserPrompt }, filePart(file, openRouter)] },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "receipt_draft", strict: true, schema: receiptOutputSchema },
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
        if (file.mediaType === "application/pdf") body.plugins = [{ id: "file-parser", pdf: { engine: "native" } }];
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

      // One deadline for the request and for reading the body.
      const deadline = AbortSignal.timeout(timeoutMs);
      let payload: unknown;
      try {
        const response = await doFetch(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal: deadline });
        if (!response.ok) throw new ReceiptError("provider", undefined, `HTTP ${response.status}`);
        payload = await response.json();
      } catch (error) {
        if (deadline.aborted) throw receiptTimeoutError();
        if (error instanceof ReceiptError) throw error;
        if (error instanceof SyntaxError) throw new ReceiptError("invalid_response", undefined, "response body is not JSON");
        throw new ReceiptError("provider", undefined, `network error (${error instanceof Error ? error.name : "unknown"})`);
      }

      const completion = chatCompletionSchema.safeParse(payload);
      if (!completion.success) throw new ReceiptError("invalid_response", undefined, "unexpected response shape");
      const [choice] = completion.data.choices;
      // https://openrouter.ai/docs/api_reference/overview#finish-reason
      if (choice.message?.refusal || choice.finish_reason === "content_filter") {
        throw new ReceiptError("refused", undefined, "model refused");
      }
      if (choice.finish_reason === "error") throw new ReceiptError("provider", undefined, "finish_reason error");
      if (choice.finish_reason === "length") throw new ReceiptError("invalid_response", undefined, "output truncated");
      const content = choice.message?.content;
      if (typeof content !== "string") throw new ReceiptError("invalid_response", undefined, "no message content");

      const usage = completion.data.usage
        ? { inputTokens: completion.data.usage.prompt_tokens ?? null, outputTokens: completion.data.usage.completion_tokens ?? null }
        : null;
      return { raw: parseProviderJson(content), usage };
    },
  };
}
