import { abortError, AiError } from "./errors";

export const aiProviderNames = ["openrouter", "openai-compatible", "anthropic"] as const;
export type AiProviderName = (typeof aiProviderNames)[number];

/** Files a provider may receive. Checking size and type (by magic bytes) is the caller's job. */
export type AiFileMediaType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
export type AiFile = { bytes: Uint8Array; mediaType: AiFileMediaType };

/** JSON Schema of the answer, sent as structured outputs. All fields required, `additionalProperties: false`. */
export type AiOutputSchema = { name: string; schema: Readonly<Record<string, unknown>> };

/** Anthropic only (`output_config.effort`); other providers ignore it. */
export type AiEffort = "low" | "medium" | "high";

type AiContent = { text: string; file?: AiFile } | { text?: string; file: AiFile };

/**
 * One call to the model. The content is non-blank text, a file or both. Limits belong to the feature
 * that calls.
 */
export type AiRequest = AiContent & {
  system: string;
  output: AiOutputSchema;
  /** The whole request including reading the response body; no retries. */
  timeoutMs: number;
  /**
   * Output limit (`max_tokens`). On Anthropic it also covers adaptive thinking. Anthropic's SDK refuses a
   * large non-streaming limit (about 21k tokens and more) unless a timeout is given; the adapter always
   * passes `timeoutMs`, so it goes through. Streaming is left for the cookbook import, if it needs it.
   */
  maxOutputTokens: number;
  effort?: AiEffort;
  /** Lets the caller stop the call (e.g. an abandoned import); joined with the timeout. */
  signal?: AbortSignal;
};

export type AiUsage = { inputTokens: number | null; outputTokens: number | null };

/** Unvalidated JSON from the model (the caller validates it) and token usage, when the provider gives it. */
export type AiResult = { raw: unknown; usage: AiUsage | null };

/**
 * One configured provider. One request per call, no retries. Never stores what it sends.
 * Throws `AiError` on any failure.
 */
export interface AiProvider {
  readonly provider: AiProviderName;
  readonly model: string;
  /** Whether a PDF can go in `file`. The only place that says so (see `aiPdfSupported`). */
  readonly pdf: boolean;
  generate(request: AiRequest): Promise<AiResult>;
}

export function base64(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

export function dataUrl(file: AiFile) {
  return `data:${file.mediaType};base64,${base64(file.bytes)}`;
}

/** Parses the model's text answer as JSON; anything else is an invalid response. */
export function parseJsonOutput(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("invalid_response", "response is not valid JSON");
  }
}

/** A token counter only when it is a number. */
export const tokenCount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Checks a request before any transport: some content, a caller that has not given up yet. Returns the
 * deadline signal (timeout) and the signal to pass to the transport (timeout or caller).
 */
export function startCall(request: AiRequest) {
  if (!request.file && !request.text?.trim()) throw new AiError("empty_input", "no text and no file");
  if (request.signal?.aborted) throw abortError(false);
  const deadline = AbortSignal.timeout(request.timeoutMs);
  const signal = request.signal ? AbortSignal.any([deadline, request.signal]) : deadline;
  return { deadline, signal, aborted: () => (signal.aborted ? abortError(deadline.aborted) : null) };
}

/** Text to send: blank text next to a file is left out. */
export const requestText = (request: AiRequest) => (request.text?.trim() ? request.text : undefined);
