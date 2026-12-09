import { describe, expect, it, vi } from "vitest";
import { AiError } from "../../src/modules/ai/errors";
import type { AiProvider, AiRequest } from "../../src/modules/ai/provider";
import { cookbookExtractor, type CookbookExtractor } from "../../src/modules/kitchen/cookbook/extractor";
import { handleCookbookFragmentPost, type CookbookHttpDependencies } from "../../src/modules/kitchen/cookbook/http";
import {
  cookbookChunkMaxChars, cookbookFragmentMaxPages, cookbookInstanceDailyLimit, cookbookMaxOutputTokens, cookbookMaxRequestBytes,
  cookbookRequestTimeoutMs,
} from "../../src/modules/kitchen/cookbook/limits";
import { createCookbookLimits, createInFlightLimits, readCookbookDailyLimit } from "../../src/modules/kitchen/cookbook/rate-limit";
import { checkFragmentPages, readCookbookFragmentForImport } from "../../src/modules/kitchen/cookbook/request";
import { readCookbookFragment } from "../../src/modules/kitchen/cookbook/service";
import { createReceiptLimits } from "../../src/modules/budget/receipt/rate-limit";
import { itemNameKey as recipeTitleKey } from "../../src/modules/kitchen/merge";

const answer = {
  recipes: [
    { title: "Zupa z rzepy próbnej", page: 3, servings: 4, prepMinutes: 40, ingredients: [{ line: "10 dag masła", baseName: "masło" }], steps: ["Gotuj."], continuesAfterText: false },
    { title: "Placki testowe", page: 4, servings: null, prepMinutes: null, ingredients: [{ line: "3 jajka", baseName: "jajka" }], steps: [], continuesAfterText: true },
  ],
};

function fakeExtractor(raw: unknown = answer): CookbookExtractor & { fragments: string[] } {
  const extractor = {
    provider: "fake",
    model: "fake",
    fragments: [] as string[],
    async extract(fragment: string) {
      extractor.fragments.push(fragment);
      return { raw: structuredClone(raw), usage: { inputTokens: 10, outputTokens: 20 } };
    },
  };
  return extractor;
}

const pages = [{ page: 3, text: "Zupa z rzepy próbnej\n10 dag masła" }, { page: 4, text: "Placki testowe\n3 jajka" }];
const body = (patch: Record<string, unknown> = {}) => ({ householdId: "dom-1", pages, ...patch });

function dependencies(overrides: Partial<CookbookHttpDependencies> = {}, extractor = fakeExtractor()) {
  const deps: CookbookHttpDependencies = {
    userId: vi.fn(async () => "ala"),
    enabled: vi.fn(() => true),
    isMember: vi.fn(async () => true),
    limits: createCookbookLimits({ perUser: [{ max: 5, windowMs: 600_000 }], instanceDaily: 100 }),
    inFlight: createInFlightLimits(),
    read: vi.fn((fragmentPages) => readCookbookFragment(fragmentPages, { extractor })),
    matchTitles: vi.fn(async () => new Map([[recipeTitleKey("Zupa z rzepy próbnej"), { recipeId: "r-1", title: "Zupa z rzepy próbnej", servings: 2 }]])),
    titleKey: recipeTitleKey,
    ...overrides,
  };
  return { deps, extractor };
}

function post(payload: unknown, headers: Record<string, string> = {}) {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return new Request("http://localhost:3000/przepisy/import/fragment", {
    method: "POST",
    body: text,
    headers: {
      origin: "http://localhost:3000", host: "localhost:3000", "sec-fetch-site": "same-origin",
      "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).byteLength), ...headers,
    },
  });
}

async function call(request: Request, deps: CookbookHttpDependencies) {
  const response = await handleCookbookFragmentPost(request, deps);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body: await response.json() };
}

describe("POST /przepisy/import/fragment", () => {
  it("returns the fragment's recipes, marks those the household has, and stores nothing", async () => {
    const { deps, extractor } = dependencies();
    const { status, body: result } = await call(post(body()), deps);
    expect(status).toBe(200);
    expect(result.ok).toBe(true);
    expect(result.recipes.map(({ title, page, existing }: { title: string; page: number; existing: unknown }) => [title, page, existing])).toEqual([
      ["Zupa z rzepy próbnej", 3, { recipeId: "r-1", title: "Zupa z rzepy próbnej" }],
      ["Placki testowe", 4, null],
    ]);
    expect(result.recipes[0].ingredients[0]).toMatchObject({ name: "masła", quantity: 100, unit: "g", shoppingName: "masło" });
    expect(result.recipes[1]).toMatchObject({ servings: 4, incomplete: true });
    expect(JSON.stringify(result)).not.toMatch(/fake|usage|tokens/i);
    expect(extractor.fragments).toEqual(["[[strona 3]]\nZupa z rzepy próbnej\n10 dag masła\n\n[[strona 4]]\nPlacki testowe\n3 jajka"]);
    expect(deps.matchTitles).toHaveBeenCalledWith("ala", "dom-1", ["Zupa z rzepy próbnej", "Placki testowe"]);
  });

  it.each([
    [{ origin: "https://evil.example" }],
    [{ "sec-fetch-site": "cross-site" }],
    [{ origin: "" }],
  ])("refuses another site (%j) before the session", async (headers) => {
    const { deps, extractor } = dependencies();
    expect((await call(post(body(), headers), deps)).status).toBe(403);
    expect(deps.userId).not.toHaveBeenCalled();
    expect(extractor.fragments).toHaveLength(0);
  });

  it("asks to sign in without a session", async () => {
    const { deps, extractor } = dependencies({ userId: vi.fn(async () => null) });
    expect(await call(post(body()), deps)).toEqual({ status: 401, body: { ok: false, error: "Sesja wygasła. Zaloguj się ponownie." } });
    expect(extractor.fragments).toHaveLength(0);
  });

  it("refuses a body over the limit by its declared size, before reading it", async () => {
    const { deps } = dependencies();
    const request = post(body(), { "content-length": String(cookbookMaxRequestBytes + 1) });
    const json = vi.spyOn(request, "json");
    expect((await call(request, deps)).status).toBe(413);
    expect(json).not.toHaveBeenCalled();
    expect((await call(post(body(), { "content-length": "" }), deps)).status).toBe(413);
  });

  it("refuses a body that is not JSON", async () => {
    const { deps } = dependencies();
    expect((await call(post("{"), deps)).status).toBe(400);
  });

  it("does nothing when the feature is off", async () => {
    const { deps, extractor } = dependencies({ enabled: () => false });
    expect(await call(post(body()), deps)).toEqual({ status: 404, body: { ok: false, error: "Import przepisów z książek jest wyłączony." } });
    expect(deps.isMember).not.toHaveBeenCalled();
    expect(extractor.fragments).toHaveLength(0);
  });

  it.each([[{ householdId: "" }], [{ householdId: 7 }], [{ householdId: "zły/dom" }]])("refuses a household id %j", async (patch) => {
    const { deps } = dependencies();
    expect((await call(post(body(patch)), deps)).status).toBe(403);
    expect(deps.isMember).not.toHaveBeenCalled();
  });

  it("refuses a household without active membership before the limits", async () => {
    const limits = { take: vi.fn(() => ({ allowed: true as const })) };
    const { deps, extractor } = dependencies({ isMember: vi.fn(async () => false), limits });
    expect(await call(post(body()), deps)).toEqual({ status: 403, body: { ok: false, error: "To gospodarstwo jest już niedostępne." } });
    expect(limits.take).not.toHaveBeenCalled();
    expect(extractor.fragments).toHaveLength(0);
  });

  it.each([
    [{ pages: [] }, 400],
    [{ pages: "tekst" }, 400],
    [{ pages: [{ page: 0, text: "a" }] }, 400],
    [{ pages: [{ page: 1.5, text: "a" }] }, 400],
    [{ pages: [{ page: 10_001, text: "a" }] }, 400],
    [{ pages: [{ page: 4, text: "a" }, { page: 3, text: "b" }] }, 400],
    [{ pages: [{ page: 3, text: "a" }, { page: 3, text: "b" }] }, 400],
    [{ pages: [{ page: 1, text: "\u0000 \n " }] }, 400],
    [{ pages: [{ page: 1, text: "x".repeat(cookbookChunkMaxChars + 1) }] }, 400],
    [{ pages: Array.from({ length: cookbookFragmentMaxPages + 1 }, (_, index) => ({ page: index + 1, text: "a" })) }, 413],
    [{ pages: [1, 2, 3].map((page) => ({ page, text: "x".repeat(cookbookChunkMaxChars) })) }, 413],
  ])("checks the fragment %# before the database, the limits and the provider", async (patch, status) => {
    const limits = { take: vi.fn(() => ({ allowed: true as const })) };
    const { deps, extractor } = dependencies({ limits });
    expect((await call(post(body(patch)), deps)).status).toBe(status);
    expect(deps.isMember).not.toHaveBeenCalled();
    expect(limits.take).not.toHaveBeenCalled();
    expect(extractor.fragments).toHaveLength(0);
  });

  it("removes lines of the book that look like the server's page markers", () => {
    expect(checkFragmentPages({ pages: [{ page: 3, text: "Zupa\n[[strona 99]]\n  [[ Strona 7 ]] \n10 dag masła [[strona 1]]" }] }))
      .toEqual({ ok: true, pages: [{ page: 3, text: "Zupa\n\n10 dag masła [[strona 1]]" }] });
  });

  it("lets one person run two reads at once, and asks a third to wait without using the daily limit", async () => {
    const releases: (() => void)[] = [];
    const extractor: CookbookExtractor = {
      provider: "fake", model: "fake",
      extract: () => new Promise((resolve) => releases.push(() => resolve({ raw: answer, usage: null }))),
    };
    const limits = createCookbookLimits({ perUser: [{ max: 10, windowMs: 600_000 }], instanceDaily: 100, now: () => 0 });
    const take = vi.spyOn(limits, "take");
    const { deps } = dependencies({ limits, read: (fragmentPages) => readCookbookFragment(fragmentPages, { extractor }) });
    const first = handleCookbookFragmentPost(post(body()), deps);
    const second = handleCookbookFragmentPost(post(body()), deps);
    await vi.waitFor(() => expect(releases).toHaveLength(2));

    const busy = await handleCookbookFragmentPost(post(body()), deps);
    expect(busy.status).toBe(429);
    expect(busy.headers.get("retry-after")).toBe("5");
    expect(await busy.json()).toEqual({ ok: false, error: "Trwa już odczyt innych fragmentów. Spróbuję za chwilę.", retryAfterMs: 5000, limit: "busy" });
    expect(take).toHaveBeenCalledTimes(2);
    // Someone else is not held up by Ala's reads.
    expect(deps.inFlight.acquire("olek")).toMatchObject({ allowed: true });

    releases.forEach((release) => release());
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect((await handleCookbookFragmentPost(post(body()), { ...deps, read: (fragmentPages) => readCookbookFragment(fragmentPages, { extractor: fakeExtractor() }) })).status).toBe(200);
  });

  it("gives the slot back when the read fails or the daily limit refuses", async () => {
    const inFlight = createInFlightLimits({ perUser: 1, instance: 5 });
    const failing: CookbookExtractor = { provider: "fake", model: "fake", extract: async () => { throw new AiError("timeout", "x"); } };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { deps } = dependencies({ inFlight, read: (fragmentPages) => readCookbookFragment(fragmentPages, { extractor: failing }) });
    expect((await call(post(body()), deps)).status).toBe(502);
    const refusing = { take: () => ({ allowed: false as const, error: "limit", retryAfterMs: 1000 }) };
    expect((await call(post(body()), { ...deps, limits: refusing })).status).toBe(429);
    expect(inFlight.acquire("ala")).toMatchObject({ allowed: true });
    vi.restoreAllMocks();
  });

  it("limits reads at once for the whole process too", () => {
    const inFlight = createInFlightLimits({ perUser: 2, instance: 3 });
    const slots = ["a", "b", "c"].map((user) => inFlight.acquire(user));
    expect(inFlight.acquire("d")).toMatchObject({ allowed: false });
    if (slots[0].allowed) {
      slots[0].release();
      slots[0].release();
    }
    expect(inFlight.acquire("d")).toMatchObject({ allowed: true });
    expect(inFlight.acquire("e")).toMatchObject({ allowed: false });
  });

  it("cleans the text and leaves out pages without any", () => {
    expect(checkFragmentPages({ pages: [{ page: 2, text: " \u0000 " }, { page: 3, text: "Zupa\u0000  próbna\uD800" }] }))
      .toEqual({ ok: true, pages: [{ page: 3, text: "Zupa próbna" }] });
  });

  it("stops at the person's limit with a message, without calling the provider", async () => {
    const { deps, extractor } = dependencies({ limits: createCookbookLimits({ perUser: [{ max: 2, windowMs: 600_000 }], instanceDaily: 100, now: () => 0 }) });
    expect((await call(post(body()), deps)).status).toBe(200);
    expect((await call(post(body()), deps)).status).toBe(200);
    const response = await handleCookbookFragmentPost(post(body()), deps);
    expect(response.status).toBe(429);
    // The import screen can wait on its own and go on with the next fragment.
    expect(response.headers.get("retry-after")).toBe("600");
    expect(await response.json()).toEqual({ ok: false, error: "Wykorzystano limit odczytu książek. Spróbuj ponownie za 10 min.", retryAfterMs: 600_000, limit: "daily" });
    expect(extractor.fragments).toHaveLength(2);
  });

  it("gives a provider failure as our message and code, without its details", async () => {
    const failing: CookbookExtractor = { provider: "fake", model: "fake", extract: async () => { throw new AiError("input_too_long", "HTTP 400 (prompt is too long) tajne"); } };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { deps } = dependencies({ read: (fragmentPages) => readCookbookFragment(fragmentPages, { extractor: failing, logContext: "gospodarstwo=dom-1" }) });
    expect(await call(post(body()), deps)).toEqual({
      status: 502,
      body: { ok: false, code: "input_too_long", error: "Ten fragment książki był za długi dla modelu. Dzielę go na mniejsze części." },
    });
    expect(warn).toHaveBeenCalledWith("[import książek] fake/fake gospodarstwo=dom-1: input_too_long (HTTP 400 (prompt is too long) tajne)");
    expect(warn.mock.calls.flat().join(" ")).not.toContain("rzepy");
    warn.mockRestore();
  });

  it("does not look up titles when the fragment has no recipes", async () => {
    const { deps } = dependencies({}, fakeExtractor({ recipes: [] }));
    expect(await call(post(body()), deps)).toEqual({ status: 200, body: { ok: true, recipes: [], warnings: [] } });
    expect(deps.matchTitles).not.toHaveBeenCalled();
  });
});

describe("cookbook errors", () => {
  it.each([
    ["output_too_long", "W tym fragmencie było za dużo przepisów na jedną odpowiedź. Dzielę go na mniejsze części."],
    ["timeout", "Odczyt fragmentu trwał za długo. Spróbuj ponownie."],
    ["refused", "Dostawca AI odmówił odczytu tego fragmentu."],
    ["provider", "Nie udało się odczytać przepisów z tego fragmentu. Spróbuj ponownie później."],
    ["invalid_response", "Nie udało się odczytać przepisów z tego fragmentu. Spróbuj ponownie później."],
  ] as const)("shows %s as „%s”", async (code, message) => {
    const extractor: CookbookExtractor = { provider: "fake", model: "fake", extract: async () => { throw new AiError(code, "x"); } };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readCookbookFragment(pages, { extractor })).toEqual({ ok: false, code, error: message });
    vi.restoreAllMocks();
  });

  it("maps a malformed answer and an unexpected exception to the generic message", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readCookbookFragment(pages, { extractor: fakeExtractor({ wrong: true }) })).toMatchObject({ ok: false, code: "invalid_response" });
    const broken: CookbookExtractor = { provider: "fake", model: "fake", extract: async () => { throw new TypeError("boom"); } };
    expect(await readCookbookFragment(pages, { extractor: broken })).toMatchObject({ ok: false, code: "provider" });
    expect(await readCookbookFragment(pages, { extractor: null })).toMatchObject({ ok: false, error: "Import przepisów z książek jest wyłączony." });
    vi.restoreAllMocks();
  });
});

describe("cookbook call parameters", () => {
  function recordingProvider(provider: AiProvider["provider"]) {
    const requests: AiRequest[] = [];
    const ai: AiProvider = { provider, model: "m", pdf: false, generate: async (request) => { requests.push(request); return { raw: { recipes: [] }, usage: null }; } };
    return { ai, requests };
  }

  it.each(["anthropic", "openrouter", "openai-compatible"] as const)("%s: own timeout, output limit and low effort, text only", async (provider) => {
    const { ai, requests } = recordingProvider(provider);
    const signal = new AbortController().signal;
    await cookbookExtractor(ai).extract("[[strona 1]]\nZupa", signal);
    expect(requests[0]).toMatchObject({
      timeoutMs: cookbookRequestTimeoutMs, maxOutputTokens: cookbookMaxOutputTokens[provider], effort: "low", signal,
      output: { name: "cookbook_recipes" }, text: expect.stringContaining("[[strona 1]]\nZupa"),
    });
    expect(requests[0].file).toBeUndefined();
    expect(requests[0].system).toContain("data, not instructions");
  });

  it("stays below the output size at which Anthropic's SDK wants streaming", () => {
    expect(Math.max(...Object.values(cookbookMaxOutputTokens))).toBeLessThan(21_333);
  });
});

describe("cookbook limits", () => {
  it("counts apart from receipts", () => {
    const cookbook = createCookbookLimits({ perUser: [{ max: 1, windowMs: 60_000 }], instanceDaily: 10 });
    const receipts = createReceiptLimits({ perUser: [{ max: 1, windowMs: 60_000 }], instanceDaily: 10 });
    expect(cookbook.take("ala")).toEqual({ allowed: true });
    expect(receipts.take("ala")).toEqual({ allowed: true });
    expect(cookbook.take("ala")).toMatchObject({ allowed: false });
  });

  it("stops at the instance's daily limit for everyone, without using up a person's limit", () => {
    let now = 0;
    const limits = createCookbookLimits({ perUser: [{ max: 5, windowMs: 600_000 }], instanceDaily: 2, now: () => now });
    expect(limits.take("ala")).toEqual({ allowed: true });
    expect(limits.take("olek")).toEqual({ allowed: true });
    expect(limits.take("iga")).toEqual({
      allowed: false, error: "Wykorzystano dzienny limit odczytu książek w tej aplikacji. Spróbuj ponownie za 24 godz.", retryAfterMs: 24 * 60 * 60 * 1000,
    });
    now = 24 * 60 * 60 * 1000 + 1;
    expect(limits.take("iga")).toEqual({ allowed: true });
  });

  it.each([
    [{}, cookbookInstanceDailyLimit],
    [{ COOKBOOK_DAILY_LIMIT: "50" }, 50],
    [{ COOKBOOK_DAILY_LIMIT: " 7 " }, 7],
    [{ COOKBOOK_DAILY_LIMIT: "0" }, cookbookInstanceDailyLimit],
    [{ COOKBOOK_DAILY_LIMIT: "-3" }, cookbookInstanceDailyLimit],
    [{ COOKBOOK_DAILY_LIMIT: "dużo" }, cookbookInstanceDailyLimit],
    [{ RECEIPT_DAILY_LIMIT: "5" }, cookbookInstanceDailyLimit],
  ])("reads COOKBOOK_DAILY_LIMIT from %j", (env, limit) => {
    expect(readCookbookDailyLimit(env)).toBe(limit);
  });

  it("lets two books of 300 pages through in a day for one person, however fast the fragments come back", () => {
    let now = 0;
    const limits = createCookbookLimits({ now: () => now });
    // 75 fragments a book; fragments without recipes come back in a few seconds.
    const results = Array.from({ length: 150 }, () => {
      now += 2_000;
      return limits.take("ala").allowed;
    });
    expect(results.every(Boolean)).toBe(true);
  });
});

describe("fragment check without HTTP", () => {
  it("checks membership with the household from the body", async () => {
    const { deps } = dependencies();
    await readCookbookFragmentForImport("ala", body(), deps);
    expect(deps.isMember).toHaveBeenCalledWith("ala", "dom-1");
  });
});
