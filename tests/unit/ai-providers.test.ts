import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnthropicProvider } from "../../src/modules/ai/anthropic";
import { aiEnabled, aiPdfSupported, createAiProvider } from "../../src/modules/ai/config";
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
    const started = Date.now();
    expect((await aiError(provider.generate({ ...textRequest, timeoutMs: 30 }))).code).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(2_000);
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
    const started = Date.now();
    expect((await aiError(provider.generate({ ...textRequest, timeoutMs: 30 }))).code).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(2_000);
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
