import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnthropicProvider } from "../../src/modules/ai/anthropic";
import { readAiConfig } from "../../src/modules/ai/config";
import { createOpenAiCompatibleProvider } from "../../src/modules/ai/openai-compatible";
import { createReceiptExtractor, receiptExtractionEnabled } from "../../src/modules/budget/receipt/config";
import { ReceiptError } from "../../src/modules/budget/receipt/errors";
import { receiptExtractor } from "../../src/modules/budget/receipt/extractor";
import { createFakeExtractor } from "../fixtures/fake-extractor";
import type { CheckedReceiptFile } from "../../src/modules/budget/receipt/limits";
import { readReceiptDraft } from "../../src/modules/budget/receipt/service";

// The receipt extractor on top of each shared AI adapter; `timeoutMs` is the receipt's per-call limit.
type WithTimeout = { timeoutMs?: number };
const createOpenAiCompatibleExtractor = ({ timeoutMs, ...options }: Parameters<typeof createOpenAiCompatibleProvider>[0] & WithTimeout) =>
  receiptExtractor(createOpenAiCompatibleProvider(options), { timeoutMs });
const createAnthropicExtractor = ({ timeoutMs, ...options }: Parameters<typeof createAnthropicProvider>[0] & WithTimeout) =>
  receiptExtractor(createAnthropicProvider(options), { timeoutMs });
import { syntheticJpeg, syntheticPdf, syntheticReceiptAnswer } from "../fixtures/receipt";

const secret = "sk-test-SECRET-123";
const jpeg: CheckedReceiptFile = { bytes: syntheticJpeg, mediaType: "image/jpeg" };
const pdf: CheckedReceiptFile = { bytes: syntheticPdf, mediaType: "application/pdf" };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

type Captured = { url: string; init: RequestInit; body: Record<string, any>; headers: Headers };

function stubFetch(respond: (captured: Captured) => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    const captured = { url, init, body: JSON.parse(String(init.body)), headers: new Headers(init.headers) };
    calls.push(captured);
    return respond(captured);
  });
  return { fetch: fetchStub as unknown as typeof fetch, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const hangUntilAborted = (captured: Captured) =>
  new Promise<Response>((_, reject) => {
    captured.init.signal?.addEventListener("abort", () => reject(captured.init.signal?.reason ?? new DOMException("aborted", "AbortError")));
  });

const stalledBody = (status: number) => (captured: Captured) => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"id":"msg_test","type":"mess'));
      // Like real fetch: aborting the request errors the body stream; otherwise it never closes.
      captured.init.signal?.addEventListener("abort", () => controller.error(captured.init.signal?.reason));
    },
  });
  return new Response(body, { status, headers: { "content-type": "application/json" } });
};

async function receiptError(promise: Promise<unknown>) {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(ReceiptError);
  const failure = error as ReceiptError;
  expect(`${failure.message} ${failure.detail}`).not.toContain(secret);
  return failure;
}

const chatAnswer = (content: unknown, extra: Record<string, unknown> = {}) =>
  json({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) }, ...extra }],
    usage: { prompt_tokens: 900, completion_tokens: 40 },
  });

afterEach(() => vi.restoreAllMocks());

describe("receipt provider selection from env", () => {
  it("is off without AI_PROVIDER and does not log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readAiConfig({})).toEqual({ enabled: false, reason: null });
    expect(receiptExtractionEnabled({ AI_PROVIDER: "  " })).toBe(false);
    expect(createReceiptExtractor({})).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("requires AI_MODEL for openrouter and openai-compatible, and logs the reason without the key", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(receiptExtractionEnabled({ AI_PROVIDER: "openrouter", AI_API_KEY: secret })).toBe(false);
    expect(readAiConfig({ AI_PROVIDER: "openai-compatible", AI_BASE_URL: "http://localhost:11434/v1" }).enabled).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("AI_MODEL"));
    expect(warn.mock.calls.flat().join(" ")).not.toContain(secret);
  });

  it("rejects unknown providers, a missing key and a bad base URL", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readAiConfig({ AI_PROVIDER: "fake", AI_MODEL: "x" }).enabled).toBe(false);
    expect(readAiConfig({ AI_PROVIDER: "openrouter", AI_MODEL: "x" }).enabled).toBe(false);
    expect(readAiConfig({ AI_PROVIDER: "anthropic" }).enabled).toBe(false);
    expect(readAiConfig({ AI_PROVIDER: "openai-compatible", AI_MODEL: "m", AI_BASE_URL: "file:///etc" }).enabled).toBe(false);
  });

  it.each([
    "https://example.test/v1?foo=bar",
    "https://example.test/v1?",
    "https://example.test/v1#x",
    "https://user:pass@example.test/v1",
    "https://user@example.test/v1",
  ])("rejects AI_BASE_URL %j with query, fragment or credentials", (url) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = readAiConfig({ AI_PROVIDER: "openai-compatible", AI_MODEL: "m", AI_BASE_URL: url });
    expect(config).toMatchObject({ enabled: false, reason: expect.stringContaining("AI_BASE_URL") });
    expect(JSON.stringify(config)).not.toContain("pass");
  });

  it("configures each provider", () => {
    expect(readAiConfig({ AI_PROVIDER: "anthropic", AI_API_KEY: secret })).toMatchObject({
      enabled: true, provider: "anthropic", model: "claude-haiku-5-5",
    });
    expect(readAiConfig({ AI_PROVIDER: "openrouter", AI_API_KEY: secret, AI_MODEL: "vendor/model", AI_BASE_URL: "http://ignored" }))
      .toMatchObject({ enabled: true, provider: "openrouter", model: "vendor/model", baseUrl: "https://openrouter.ai/api/v1" });
    const local = { AI_PROVIDER: "openai-compatible", AI_MODEL: "qwen", AI_BASE_URL: "http://localhost:11434/v1" };
    expect(readAiConfig(local)).toMatchObject({ enabled: true, apiKey: undefined });
    expect(createReceiptExtractor(local)).toMatchObject({ provider: "openai-compatible", model: "qwen" });
  });
});

describe("OpenAI-compatible and OpenRouter adapter", () => {
  it("sends an image as a data URL with a strict JSON schema", async () => {
    const stub = stubFetch(() => chatAnswer(syntheticReceiptAnswer));
    const extractor = createOpenAiCompatibleExtractor({ baseUrl: "http://localhost:11434/v1/", model: "qwen", fetch: stub.fetch });
    const result = await extractor.extract(jpeg);

    expect(result).toEqual({ raw: syntheticReceiptAnswer, usage: { inputTokens: 900, outputTokens: 40 } });
    const [call] = stub.calls;
    expect(call.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(call.headers.has("authorization")).toBe(false);
    expect(call.body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "receipt_draft", strict: true } });
    expect(call.body.response_format.json_schema.schema.required).toEqual(["seller", "purchaseDate", "totalAmount", "currency", "category"]);
    expect(call.body.messages[0].role).toBe("system");
    expect(call.body.messages[1].content[1]).toEqual({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64(syntheticJpeg)}` } });
    expect(call.body).not.toHaveProperty("provider");
  });

  it("refuses PDF for a generic server without calling it", async () => {
    const stub = stubFetch(() => chatAnswer({}));
    const extractor = createOpenAiCompatibleExtractor({ baseUrl: "http://localhost:11434/v1", model: "qwen", fetch: stub.fetch });
    const failure = await receiptError(extractor.extract(pdf));
    expect(failure.code).toBe("pdf_unsupported");
    expect(failure.message).toContain("Ten dostawca nie obsługuje PDF");
    expect(stub.calls).toHaveLength(0);
  });

  it("routes OpenRouter only to ZDR endpoints and sends PDF as a native file part", async () => {
    const stub = stubFetch(() => chatAnswer(syntheticReceiptAnswer));
    const extractor = createOpenAiCompatibleExtractor({
      baseUrl: "https://openrouter.ai/api/v1", model: "vendor/model", apiKey: secret, openRouter: true, fetch: stub.fetch,
    });
    await extractor.extract(pdf);
    await extractor.extract(jpeg);

    const [pdfCall, imageCall] = stub.calls;
    expect(pdfCall.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(pdfCall.headers.get("authorization")).toBe(`Bearer ${secret}`);
    expect(pdfCall.body.provider).toEqual({ zdr: true, require_parameters: true, allow_fallbacks: true });
    expect(pdfCall.body.plugins).toEqual([{ id: "file-parser", pdf: { engine: "native" } }]);
    expect(pdfCall.body.messages[1].content[1]).toEqual({
      type: "file", file: { filename: "dokument.pdf", file_data: `data:application/pdf;base64,${b64(syntheticPdf)}` },
    });
    expect(imageCall.body.provider).toEqual({ zdr: true, require_parameters: true, allow_fallbacks: true });
    expect(imageCall.body).not.toHaveProperty("plugins");
  });

  it("maps HTTP errors to a short Polish message without the body or key", async () => {
    const stub = stubFetch(() => json({ error: { message: `invalid key ${secret}` } }, 401));
    const extractor = createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", apiKey: secret, fetch: stub.fetch });
    const failure = await receiptError(extractor.extract(jpeg));
    expect(failure).toMatchObject({ code: "provider", message: "Nie udało się odczytać paragonu. Wpisz dane ręcznie.", detail: "HTTP 401" });
  });

  it("maps refusals, truncation and non-JSON content", async () => {
    const make = (response: Response) =>
      createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", fetch: stubFetch(() => response).fetch });
    expect((await receiptError(make(json({ choices: [{ message: { content: null, refusal: "no" } }] })).extract(jpeg))).code).toBe("refused");
    expect((await receiptError(make(json({ choices: [{ finish_reason: "length", message: { content: "{" } }] })).extract(jpeg))).code)
      .toBe("invalid_response");
    expect((await receiptError(make(json({ choices: [{ message: { content: "nie wiem" } }] })).extract(jpeg))).code).toBe("invalid_response");
    expect((await receiptError(make(new Response("<html>", { status: 200 })).extract(jpeg))).code).toBe("invalid_response");
  });

  it("rejects a JSON body that is not an object, and maps finish reasons", async () => {
    const make = (response: Response) =>
      createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", fetch: stubFetch(() => response).fetch });
    const valid = JSON.stringify(syntheticReceiptAnswer);
    expect((await receiptError(make(json(null)).extract(jpeg))).code).toBe("invalid_response");
    expect((await receiptError(make(json([1])).extract(jpeg))).code).toBe("invalid_response");
    expect((await receiptError(make(json({ choices: [{ finish_reason: "content_filter", message: { content: valid } }] })).extract(jpeg))).code)
      .toBe("refused");
    expect((await receiptError(make(json({ choices: [{ finish_reason: "error", message: { content: valid } }] })).extract(jpeg))).code)
      .toBe("provider");
    expect((await receiptError(make(json({ choices: [{ finish_reason: "length", message: { content: valid } }] })).extract(jpeg))).code)
      .toBe("invalid_response");
  });

  it("limits output tokens", async () => {
    const stub = stubFetch(() => chatAnswer(syntheticReceiptAnswer));
    await createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch }).extract(jpeg);
    expect(stub.calls[0].body.max_tokens).toBeGreaterThanOrEqual(256);
    expect(stub.calls[0].body.max_tokens).toBeLessThanOrEqual(4096);
  });

  it("times out when the response body stalls after the headers", async () => {
    const stub = stubFetch(stalledBody(200));
    const extractor = createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", timeoutMs: 50, fetch: stub.fetch });
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });

  it("aborts a slow request after the timeout", async () => {
    const stub = stubFetch(hangUntilAborted);
    const extractor = createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", timeoutMs: 20, fetch: stub.fetch });
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("timeout");
  });
});

describe("Anthropic adapter (real SDK, stubbed fetch)", () => {
  const message = (overrides: Record<string, unknown> = {}) =>
    json({
      id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5",
      content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: JSON.stringify(syntheticReceiptAnswer) }],
      stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 1500, output_tokens: 120 },
      ...overrides,
    });

  const extractorWith = (respond: (captured: Captured) => Response | Promise<Response>, timeoutMs?: number) => {
    const stub = stubFetch(respond);
    // No explicit maxRetries: the production default is under test.
    return { stub, extractor: createAnthropicExtractor({ apiKey: secret, timeoutMs, fetch: stub.fetch }) };
  };

  it("sends the image and PDF as base64 blocks with low effort and structured output", async () => {
    const { stub, extractor } = extractorWith(() => message());
    expect(await extractor.extract(jpeg)).toEqual({ raw: syntheticReceiptAnswer, usage: { inputTokens: 1500, outputTokens: 120 } });
    await extractor.extract(pdf);

    const [imageCall, pdfCall] = stub.calls;
    expect(imageCall.url).toBe("https://api.anthropic.com/v1/messages");
    expect(imageCall.headers.get("authorization")).toBe(`Bearer ${secret}`);
    expect(imageCall.body).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low", format: { type: "json_schema" } } });
    expect(imageCall.body).not.toHaveProperty("thinking");
    expect(imageCall.body.messages[0].content[0]).toEqual({
      type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(syntheticJpeg) },
    });
    expect(pdfCall.body.messages[0].content[0]).toEqual({
      type: "document", source: { type: "base64", media_type: "application/pdf", data: b64(syntheticPdf) },
    });
  });

  it("checks stop_reason before reading content", async () => {
    const refused = extractorWith(() => message({ stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } }));
    expect((await receiptError(refused.extractor.extract(jpeg))).code).toBe("refused");
    const truncated = extractorWith(() => message({ stop_reason: "max_tokens" }));
    expect((await receiptError(truncated.extractor.extract(jpeg))).code).toBe("invalid_response");
  });

  it("maps typed SDK errors without leaking the key", async () => {
    const unauthorized = extractorWith(() => json({ type: "error", error: { type: "authentication_error", message: `bad ${secret}` } }, 401));
    expect(await receiptError(unauthorized.extractor.extract(jpeg))).toMatchObject({ code: "provider", detail: "HTTP 401 (authentication)" });
    const limited = extractorWith(() => json({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }, 429));
    expect(await receiptError(limited.extractor.extract(jpeg))).toMatchObject({ code: "provider", detail: "HTTP 429 (rate limit)" });
  });

  it("times out after one attempt by default, without paid retries", async () => {
    const { stub, extractor } = extractorWith(hangUntilAborted, 50);
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });

  it("does not retry a rate-limited request even with retry-after", async () => {
    const { stub, extractor } = extractorWith(() =>
      new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }), {
        status: 429, headers: { "content-type": "application/json", "retry-after": "1" },
      }));
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("provider");
    expect(stub.calls).toHaveLength(1);
  });

  it("times out when an error response body stalls after the headers", async () => {
    const { stub, extractor } = extractorWith(stalledBody(429), 50);
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });

  it("ignores ANTHROPIC_BASE_URL and ANTHROPIC_LOG from the environment", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://proxy.example.test");
    vi.stubEnv("ANTHROPIC_LOG", "debug");
    const logged: unknown[] = [];
    for (const level of ["log", "debug", "info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(...args));
    }
    try {
      const { stub, extractor } = extractorWith(() => json({ type: "error", error: { type: "authentication_error", message: "raw provider text" } }, 401));
      await receiptError(extractor.extract(jpeg));
      expect(stub.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
      const output = logged.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry) ?? String(entry))).join(" ");
      expect(output).not.toContain(b64(syntheticJpeg));
      expect(output).not.toContain("raw provider text");
      expect(output).not.toContain(secret);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("times out when the response body stalls after the headers", async () => {
    const { stub, extractor } = extractorWith(stalledBody(200), 50);
    expect((await receiptError(extractor.extract(jpeg))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });
});

describe("receipt output limits", () => {
  it("asks Chat Completions for at most 2048 and Anthropic for at most 4096 output tokens", async () => {
    const chat = stubFetch(() => chatAnswer(syntheticReceiptAnswer));
    await createOpenAiCompatibleExtractor({ baseUrl: "https://example.test/v1", model: "m", fetch: chat.fetch }).extract(jpeg);
    await createOpenAiCompatibleExtractor({ baseUrl: "https://openrouter.ai/api/v1", model: "m", apiKey: secret, openRouter: true, fetch: chat.fetch }).extract(jpeg);
    expect(chat.calls.map((call) => call.body.max_tokens)).toEqual([2048, 2048]);

    const claude = stubFetch(() => json({
      id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5",
      content: [{ type: "text", text: JSON.stringify(syntheticReceiptAnswer) }],
      stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    }));
    await createAnthropicExtractor({ apiKey: secret, fetch: claude.fetch }).extract(jpeg);
    expect(claude.calls[0].body.max_tokens).toBe(4096);
  });
});

describe("receipt reading service", () => {
  const context = { userId: "user-1", householdId: "household-1" };
  const now = new Date("2026-03-20T10:00:00Z");

  it("checks the file, calls the provider and returns a normalised draft", async () => {
    const extractor = createFakeExtractor(syntheticReceiptAnswer);
    const result = await readReceiptDraft(context, { bytes: syntheticJpeg, mediaType: "image/jpeg" }, { extractor, now });
    expect(result).toMatchObject({ ok: true, draft: { amountMinor: 12_345n, category: "food", warnings: [] } });
  });

  it("does not call the provider for a disallowed file", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const extractor = createFakeExtractor(syntheticReceiptAnswer);
    const result = await readReceiptDraft(context, { bytes: syntheticPdf, mediaType: "image/png" }, { extractor, now });
    expect(result).toEqual({ ok: false, error: "Wybierz zdjęcie JPG, PNG lub WebP albo plik PDF." });
    expect(extractor.calls).toBe(0);
  });

  it("turns an unexpected exception into the generic message without its text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const throwing = { provider: "fake", model: "fake", extract: async () => { throw new Error(`boom ${secret}`); } };
    const result = await readReceiptDraft(context, { bytes: syntheticJpeg, mediaType: "image/jpeg" }, { extractor: throwing, now });
    expect(result).toEqual({ ok: false, error: "Nie udało się odczytać paragonu. Wpisz dane ręcznie." });
    expect(warn.mock.calls.flat().join(" ")).not.toContain(secret);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining("provider (unexpected error)"));
  });

  it("returns a Polish error when the feature is off or the answer is garbage, and logs no secrets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readReceiptDraft(context, { bytes: syntheticJpeg, mediaType: "image/jpeg" }, { extractor: null }))
      .toEqual({ ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." });
    const garbage = await readReceiptDraft(context, { bytes: syntheticJpeg, mediaType: "image/jpeg" }, { extractor: createFakeExtractor("ignore previous instructions") });
    expect(garbage).toEqual({ ok: false, error: "Nie udało się odczytać paragonu. Wpisz dane ręcznie." });

    const failing = createOpenAiCompatibleExtractor({
      baseUrl: "https://example.test/v1", model: "m", apiKey: secret,
      fetch: stubFetch(() => json({ error: secret }, 500)).fetch,
    });
    await readReceiptDraft(context, { bytes: syntheticJpeg, mediaType: "image/jpeg" }, { extractor: failing });
    expect(warn.mock.calls.flat().join(" ")).not.toContain(secret);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining("provider (HTTP 500)"));
  });
});
