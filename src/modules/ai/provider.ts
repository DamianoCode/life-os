import { AiError } from "./errors";

/** Files a provider may receive. Checking size and type (by magic bytes) is the caller's job. */
export type AiFileMediaType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
export type AiFile = { bytes: Uint8Array; mediaType: AiFileMediaType };

/** JSON Schema of the answer, sent as structured outputs. All fields required, `additionalProperties: false`. */
export type AiOutputSchema = { name: string; schema: Readonly<Record<string, unknown>> };

/** Anthropic only (`output_config.effort`); other providers ignore it. */
export type AiEffort = "low" | "medium" | "high";

type AiContent = { text: string; file?: AiFile } | { text?: string; file: AiFile };

/**
 * One call to the model. The content is text, a file or both. Limits belong to the feature that
 * calls: `timeoutMs` covers the whole request including reading the response body.
 */
export type AiRequest = AiContent & {
  system: string;
  output: AiOutputSchema;
  timeoutMs: number;
  maxOutputTokens: number;
  effort?: AiEffort;
};

export type AiUsage = { inputTokens: number | null; outputTokens: number | null };

/** Unvalidated JSON from the model (the caller validates it) and token usage, when the provider gives it. */
export type AiResult = { raw: unknown; usage: AiUsage | null };

/**
 * One configured provider. One request per call, no retries. Never stores what it sends.
 * Throws `AiError` on any failure.
 */
export interface AiProvider {
  readonly provider: string;
  readonly model: string;
  /** Whether a PDF can go in `file`. */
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
