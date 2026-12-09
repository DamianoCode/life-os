import { parseProviderJson, receiptOutputSchema } from "./draft";
import { ReceiptError } from "./errors";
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

type ChatCompletion = {
  choices?: { finish_reason?: string | null; message?: { content?: string | null; refusal?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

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

  return {
    provider: openRouter ? "openrouter" : "openai-compatible",
    model: options.model,
    async extract(file): Promise<ExtractionResult> {
      const body: Record<string, unknown> = {
        model: options.model,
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
        body.provider = { zdr: true, require_parameters: true };
        // Without an engine OpenRouter falls back to paid OCR (mistral-ocr), which ZDR does not cover.
        if (file.mediaType === "application/pdf") body.plugins = [{ id: "file-parser", pdf: { engine: "native" } }];
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

      let response: Response;
      try {
        response = await doFetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(options.timeoutMs ?? receiptRequestTimeoutMs),
        });
      } catch (error) {
        const name = error instanceof Error ? error.name : "unknown";
        if (name === "TimeoutError" || name === "AbortError") {
          throw new ReceiptError("timeout", "Odczyt paragonu trwał za długo. Wpisz dane ręcznie.", "request timed out");
        }
        throw new ReceiptError("provider", undefined, `network error (${name})`);
      }
      if (!response.ok) throw new ReceiptError("provider", undefined, `HTTP ${response.status}`);

      let completion: ChatCompletion;
      try {
        completion = (await response.json()) as ChatCompletion;
      } catch {
        throw new ReceiptError("invalid_response", undefined, "response body is not JSON");
      }
      const choice = completion.choices?.[0];
      if (choice?.message?.refusal) throw new ReceiptError("refused", undefined, "model refused");
      if (choice?.finish_reason === "length") throw new ReceiptError("invalid_response", undefined, "output truncated");
      const content = choice?.message?.content;
      if (typeof content !== "string") throw new ReceiptError("invalid_response", undefined, "no message content");

      const usage = completion.usage
        ? { inputTokens: completion.usage.prompt_tokens ?? null, outputTokens: completion.usage.completion_tokens ?? null }
        : null;
      return { raw: parseProviderJson(content), usage };
    },
  };
}
