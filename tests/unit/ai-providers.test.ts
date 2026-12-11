import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnthropicProvider } from "../../src/modules/ai/anthropic";
import { aiEnabled, aiPdfSupported, createAiProvider, readAiConfig } from "../../src/modules/ai/config";
import { AiError, aiErrorMessage } from "../../src/modules/ai/errors";
import { createOpenAiCompatibleProvider } from "../../src/modules/ai/openai-compatible";
import type { AiRequest } from "../../src/modules/ai/provider";
import { receiptErrorFromAi } from "../../src/modules/budget/receipt/errors";
import { syntheticPdf } from "../fixtures/receipt";

const secret = "sk-test-SECRET-123";
const answer = { title: "Zupa dyniowa", servings: 4 };
const output = { name: "recipe", schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"], additionalProperties: false } };
const textRequest: AiRequest = { system: "Wyodrębnij przepis.", text: "Zupa dyniowa na 4 porcje.", output, timeoutMs: 5_000, maxOutputTokens: 777 };

type Captured = { url: string; init: RequestInit; body: Record<string, any> };

function stubFetch(respond: (captured: Captured) => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const captured = { url: input instanceof Request ? input.url : String(input), init, body: JSON.parse(String(init.body)) };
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

async function aiError(promise: Promise<unknown>) {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(AiError);
  return error as AiError;
}

const chatAnswer = () =>
  json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 50, completion_tokens: 9 } });

const anthropicAnswer = () =>
  json({
    id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5",
    content: [{ type: "text", text: JSON.stringify(answer) }],
    stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 60, output_tokens: 10 },
  });

afterEach(() => vi.restoreAllMocks());

describe("shared AI config", () => {
  it("is off without AI_PROVIDER and on with a complete setup", () => {
    expect(aiEnabled({})).toBe(false);
    expect(createAiProvider({})).toBeNull();
    expect(aiEnabled({ AI_PROVIDER: "anthropic", AI_API_KEY: secret })).toBe(true);
  });

  it("logs a misconfiguration once, without the key", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = { AI_PROVIDER: "openrouter", AI_API_KEY: `${secret}-once` };
    expect(aiEnabled(env)).toBe(false);
    expect(createAiProvider(env)).toBeNull();
    expect(aiPdfSupported(env)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("AI_MODEL"));
    expect(warn.mock.calls.flat().join(" ")).not.toContain(secret);
  });

  it("says which providers read PDF", () => {
    const local = { AI_PROVIDER: "openai-compatible", AI_MODEL: "qwen", AI_BASE_URL: "http://localhost:11434/v1" };
    expect(aiPdfSupported(local)).toBe(false);
    expect(createAiProvider(local)).toMatchObject({ provider: "openai-compatible", model: "qwen", pdf: false });
    expect(aiPdfSupported({ AI_PROVIDER: "openrouter", AI_MODEL: "vendor/model", AI_API_KEY: secret })).toBe(true);
    expect(createAiProvider({ AI_PROVIDER: "anthropic", AI_API_KEY: secret })).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", pdf: true });
  });
});

describe("AI errors", () => {
  it("have a short Polish default message and keep the detail for logs", () => {
    const error = new AiError("provider", "HTTP 500");
    expect(error.message).toBe("Nie udało się połączyć z dostawcą AI. Spróbuj ponownie później.");
    expect(aiErrorMessage(error, { provider: "Nie udało się odczytać przepisu." })).toBe("Nie udało się odczytać przepisu.");
    expect(aiErrorMessage(new AiError("timeout"), { provider: "x" })).toBe("Dostawca AI odpowiadał za długo. Spróbuj ponownie później.");
  });

  it("map to receipt wording with the same code and detail", () => {
    expect(receiptErrorFromAi(new AiError("file_unsupported", "PDF"))).toMatchObject({
      code: "pdf_unsupported", message: "Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.", detail: "PDF",
    });
    expect(receiptErrorFromAi(new AiError("refused", "model refused"))).toMatchObject({
      code: "refused", message: "Nie udało się odczytać paragonu. Wpisz dane ręcznie.", detail: "model refused",
    });
    expect(receiptErrorFromAi(new AiError("timeout", "request timed out")).message).toBe("Odczyt paragonu trwał za długo. Wpisz dane ręcznie.");
  });
});

describe("OpenAI-compatible adapter, generic calls", () => {
  it("sends text only, with the caller's schema and output token limit", async () => {
    const stub = stubFetch(chatAnswer);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "http://localhost:11434/v1", model: "qwen", fetch: stub.fetch });
    expect(await provider.generate({ ...textRequest, effort: "low" })).toEqual({ raw: answer, usage: { inputTokens: 50, outputTokens: 9 } });

    const [call] = stub.calls;
    expect(call.body.max_tokens).toBe(777);
    expect(call.body.messages).toEqual([
      { role: "system", content: "Wyodrębnij przepis." },
      { role: "user", content: [{ type: "text", text: "Zupa dyniowa na 4 porcje." }] },
    ]);
    expect(call.body.response_format).toEqual({ type: "json_schema", json_schema: { name: "recipe", strict: true, schema: output.schema } });
    // `effort` is Anthropic only.
    expect(JSON.stringify(call.body)).not.toContain("effort");
  });

  it("sends a PDF with text on OpenRouter, and a PDF alone without text", async () => {
    const stub = stubFetch(chatAnswer);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://openrouter.ai/api/v1", model: "m", apiKey: secret, openRouter: true, fetch: stub.fetch });
    await provider.generate({ system: "s", file: { bytes: syntheticPdf, mediaType: "application/pdf" }, output, timeoutMs: 5_000, maxOutputTokens: 100 });
    expect(stub.calls[0].body.messages[1].content).toHaveLength(1);
    expect(stub.calls[0].body.messages[1].content[0].type).toBe("file");
    expect(stub.calls[0].body.plugins).toEqual([{ id: "file-parser", pdf: { engine: "native" } }]);
  });

  it("does not add OpenRouter PDF parsing to a text-only call", async () => {
    const stub = stubFetch(chatAnswer);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://openrouter.ai/api/v1", model: "m", apiKey: secret, openRouter: true, fetch: stub.fetch });
    await provider.generate(textRequest);
    expect(stub.calls[0].body).not.toHaveProperty("plugins");
    expect(stub.calls[0].body.provider).toEqual({ zdr: true, require_parameters: true, allow_fallbacks: true });
  });

  it("refuses a PDF on a generic server before any request", async () => {
    const stub = stubFetch(chatAnswer);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "http://localhost:11434/v1", model: "qwen", fetch: stub.fetch });
    const failure = await aiError(provider.generate({ ...textRequest, file: { bytes: syntheticPdf, mediaType: "application/pdf" } }));
    expect(failure.code).toBe("file_unsupported");
    expect(stub.calls).toHaveLength(0);
  });

  it("uses each call's own timeout", async () => {
    const stub = stubFetch(hangUntilAborted);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch });
    expect((await aiError(provider.generate({ ...textRequest, timeoutMs: 30 }))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });
});

describe("Anthropic adapter, generic calls", () => {
  it("sends text only, with the caller's output token limit and no effort unless asked", async () => {
    const stub = stubFetch(anthropicAnswer);
    const provider = createAnthropicProvider({ apiKey: secret, fetch: stub.fetch });
    expect(await provider.generate(textRequest)).toEqual({ raw: answer, usage: { inputTokens: 60, outputTokens: 10 } });

    const [call] = stub.calls;
    expect(call.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call.body.max_tokens).toBe(777);
    expect(call.body.system).toBe("Wyodrębnij przepis.");
    expect(call.body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "Zupa dyniowa na 4 porcje." }] }]);
    expect(call.body.output_config).toEqual({ format: { type: "json_schema", schema: output.schema } });
  });

  it("passes the caller's effort", async () => {
    const stub = stubFetch(anthropicAnswer);
    await createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate({ ...textRequest, effort: "medium", maxOutputTokens: 8000 });
    expect(stub.calls[0].body.output_config.effort).toBe("medium");
    expect(stub.calls[0].body.max_tokens).toBe(8000);
  });

  it("sends a large output limit without the SDK's streaming guard, since each call sets its timeout", async () => {
    const stub = stubFetch(anthropicAnswer);
    await createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate({ ...textRequest, maxOutputTokens: 32_000 });
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].body.max_tokens).toBe(32_000);
  });

  it("uses each call's own timeout, without retries", async () => {
    const stub = stubFetch(hangUntilAborted);
    const provider = createAnthropicProvider({ apiKey: secret, fetch: stub.fetch });
    expect((await aiError(provider.generate({ ...textRequest, timeoutMs: 30 }))).code).toBe("timeout");
    expect(stub.calls).toHaveLength(1);
  });

  it("maps a non-JSON answer to invalid_response", async () => {
    const stub = stubFetch(() => json({
      id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5",
      content: [{ type: "text", text: "nie wiem" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const failure = await aiError(createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate(textRequest));
    expect(failure).toMatchObject({ code: "invalid_response", detail: "response is not valid JSON" });
  });
});

const anthropicMessage = (overrides: Record<string, unknown> = {}) => ({
  id: "msg_test", type: "message", role: "assistant", model: "claude-haiku-5-5",
  content: [{ type: "text", text: JSON.stringify(answer) }],
  stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 60, output_tokens: 10 },
  ...overrides,
});

describe("Anthropic response shape", () => {
  const generate = (body: unknown) =>
    createAnthropicProvider({ apiKey: secret, fetch: stubFetch(() => json(body)).fetch }).generate(textRequest);

  it.each([{}, null, [1], { content: "x", stop_reason: "end_turn" }, { content: [{ type: "text", text: 5 }], stop_reason: "end_turn" }])(
    "maps a malformed HTTP 200 body %j to invalid_response",
    async (body) => {
      expect((await aiError(generate(body))).code).toBe("invalid_response");
    },
  );

  it("returns null usage when the answer has none, and keeps only numeric counters", async () => {
    const { usage: _usage, ...withoutUsage } = anthropicMessage();
    expect((await generate(withoutUsage)).usage).toBeNull();
    expect((await generate(anthropicMessage({ usage: { input_tokens: "60", output_tokens: 10 } }))).usage)
      .toEqual({ inputTokens: null, outputTokens: 10 });
  });

  it("counts prompt cache tokens as input", async () => {
    const usage = { input_tokens: 17, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 2 };
    expect((await generate(anthropicMessage({ usage }))).usage).toEqual({ inputTokens: 6017, outputTokens: 2 });
  });

  it("checks refusal and truncation before reading the content", async () => {
    expect((await aiError(generate({ stop_reason: "refusal" }))).code).toBe("refused");
    expect((await aiError(generate({ stop_reason: "max_tokens", content: [] }))).code).toBe("output_too_long");
  });

  it("keeps the token counts of an answer cut at the output limit: it is billed", async () => {
    expect((await aiError(generate({ stop_reason: "max_tokens", content: [], usage: { input_tokens: 900, output_tokens: 8000 } }))).usage)
      .toEqual({ inputTokens: 900, outputTokens: 8000 });
  });
});

describe("Chat Completions usage", () => {
  it("keeps only numeric counters instead of failing the answer", async () => {
    const stub = stubFetch(() => json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: "50", completion_tokens: 9 },
    }));
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch });
    expect(await provider.generate(textRequest)).toEqual({ raw: answer, usage: { inputTokens: null, outputTokens: 9 } });
  });
});

describe("old RECEIPT_* provider variables", () => {
  it("turn AI off with a reason that names the new variables, logged once and without values", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = { RECEIPT_PROVIDER: "anthropic", RECEIPT_API_KEY: `${secret}-old` };
    expect(readAiConfig(env)).toMatchObject({ enabled: false, reason: expect.stringContaining("AI_PROVIDER") });
    expect(aiEnabled(env)).toBe(false);
    expect(aiEnabled(env)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("RECEIPT_"));
    expect(warn.mock.calls.flat().join(" ")).not.toContain(secret);
    expect(readAiConfig({ RECEIPT_DAILY_LIMIT: "10" })).toEqual({ enabled: false, reason: null });
  });
});

describe("empty input", () => {
  it.each(["", "  \n "])("refuses text %j without a file before any request", async (text) => {
    const chat = stubFetch(chatAnswer);
    const claude = stubFetch(anthropicAnswer);
    const request = { ...textRequest, text };
    expect((await aiError(createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: chat.fetch }).generate(request))).code)
      .toBe("empty_input");
    expect((await aiError(createAnthropicProvider({ apiKey: secret, fetch: claude.fetch }).generate(request))).code).toBe("empty_input");
    expect(chat.calls).toHaveLength(0);
    expect(claude.calls).toHaveLength(0);
  });
});

describe("input longer than the model's context", () => {
  it("is its own error on Anthropic", async () => {
    const stub = stubFetch(() => json(anthropicMessage({ stop_reason: "model_context_window_exceeded", content: [{ type: "text", text: "{" }] })));
    expect(await aiError(createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate(textRequest)))
      .toMatchObject({ code: "input_too_long", detail: "stop_reason model_context_window_exceeded" });
  });

  it("is its own error on Chat Completions, without the response text", async () => {
    const stub = stubFetch(() => json({ error: { code: "context_length_exceeded", message: `too long ${secret}` } }, 400));
    const failure = await aiError(createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch }).generate(textRequest));
    expect(failure).toMatchObject({ code: "input_too_long", detail: "HTTP 400 (context_length_exceeded)" });
    expect(`${failure.message} ${failure.detail}`).not.toContain(secret);
  });

  it("maps Anthropic's HTTP 400 \"prompt is too long\" to its own error, without the message", async () => {
    const body = { type: "error", error: { type: "invalid_request_error", message: `prompt is too long: 250000 tokens > 200000 maximum ${secret}` } };
    const stub = stubFetch(() => json(body, 400));
    const failure = await aiError(createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate(textRequest));
    expect(failure).toMatchObject({ code: "input_too_long", detail: "HTTP 400 (prompt is too long)" });
    expect(`${failure.message} ${failure.detail}`).not.toContain(secret);
  });

  it("keeps other Anthropic HTTP 400 answers as provider errors", async () => {
    const body = { type: "error", error: { type: "invalid_request_error", message: "max_tokens: too large; prompt is too long elsewhere" } };
    const stub = stubFetch(() => json(body, 400));
    expect(await aiError(createAnthropicProvider({ apiKey: secret, fetch: stub.fetch }).generate(textRequest)))
      .toMatchObject({ code: "provider", detail: "HTTP 400 (bad request)" });
  });

  it("tells an answer cut at the output limit from a malformed one, on Chat Completions", async () => {
    const stub = stubFetch(() => json({ choices: [{ finish_reason: "length", message: { content: "{\"recipes\": [" } }] }));
    expect(await aiError(createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch }).generate(textRequest)))
      .toMatchObject({ code: "output_too_long", detail: "output truncated" });
  });

  it("keeps the token counts of an answer cut at the output limit, on Chat Completions", async () => {
    const stub = stubFetch(() => json({ choices: [{ finish_reason: "length", message: { content: "{" } }], usage: { prompt_tokens: 900, completion_tokens: 8000 } }));
    expect((await aiError(createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch }).generate(textRequest))).usage)
      .toEqual({ inputTokens: 900, outputTokens: 8000 });
  });

  it("keeps other HTTP 400 answers as provider errors", async () => {
    const stub = stubFetch(() => json({ error: { code: "invalid_value", message: "x" } }, 400));
    expect(await aiError(createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch }).generate(textRequest)))
      .toMatchObject({ code: "provider", detail: "HTTP 400" });
  });
});

describe("cancelling a call", () => {
  const adapters = {
    "openai-compatible": (fetchStub: typeof fetch) => createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: fetchStub }),
    anthropic: (fetchStub: typeof fetch) => createAnthropicProvider({ apiKey: secret, fetch: fetchStub }),
  };

  it.each(Object.keys(adapters) as (keyof typeof adapters)[])("%s: aborts a running request with the caller's signal", async (name) => {
    const stub = stubFetch(hangUntilAborted);
    const controller = new AbortController();
    const pending = adapters[name](stub.fetch).generate({ ...textRequest, timeoutMs: 60_000, signal: controller.signal });
    await vi.waitFor(() => expect(stub.calls).toHaveLength(1));
    controller.abort();
    expect((await aiError(pending)).code).toBe("cancelled");
  });

  it.each(Object.keys(adapters) as (keyof typeof adapters)[])("%s: sends nothing when the signal is already aborted", async (name) => {
    const stub = stubFetch(chatAnswer);
    const failure = await aiError(adapters[name](stub.fetch).generate({ ...textRequest, signal: AbortSignal.abort() }));
    expect(failure.code).toBe("cancelled");
    expect(stub.calls).toHaveLength(0);
  });

  it("still reports a timeout as a timeout when a signal is given", async () => {
    const stub = stubFetch(hangUntilAborted);
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch });
    expect((await aiError(provider.generate({ ...textRequest, timeoutMs: 30, signal: new AbortController().signal }))).code).toBe("timeout");
  });
});

describe("parallel calls on one adapter instance", () => {
  it.each(["openai-compatible", "anthropic"] as const)("%s: each request keeps its own text and limit", async (name) => {
    const stub = stubFetch(async (captured) => {
      await new Promise((resolve) => setTimeout(resolve, captured.body.max_tokens === 32_000 ? 20 : 0));
      return name === "anthropic" ? anthropicAnswer() : chatAnswer();
    });
    const provider = name === "anthropic"
      ? createAnthropicProvider({ apiKey: secret, fetch: stub.fetch })
      : createOpenAiCompatibleProvider({ baseUrl: "https://example.test/v1", model: "m", fetch: stub.fetch });
    await Promise.all([
      provider.generate({ ...textRequest, text: "pierwszy", maxOutputTokens: 32_000 }),
      provider.generate({ ...textRequest, text: "drugi", maxOutputTokens: 777 }),
    ]);
    const sent = stub.calls.map((call) => [JSON.stringify(call.body.messages).includes("pierwszy") ? "pierwszy" : "drugi", call.body.max_tokens]);
    expect(sent).toEqual(expect.arrayContaining([["pierwszy", 32_000], ["drugi", 777]]));
  });
});
