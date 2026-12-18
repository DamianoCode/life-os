import { describe, expect, it, vi } from "vitest";
import { SafeFetchError } from "../../src/lib/safe-fetch";
import { blankSnapshot, draftSnapshot, linkFillMessage, planLinkFill } from "../../src/app/_recipes/recipe-link-fill";
import { handleRecipeLinkPost, type RecipeLinkHttpDependencies } from "../../src/modules/kitchen/link/http";
import { linkMaxRequestBytes } from "../../src/modules/kitchen/link/limits";
import { createLinkInFlight, createLinkLimits } from "../../src/modules/kitchen/link/rate-limit";
import { recipePageReaders } from "../../src/modules/kitchen/link/readers";
import { linkAiErrorMessages, linkMessages } from "../../src/modules/kitchen/link/request";
import type { LinkRecipeDraft } from "../../src/modules/kitchen/link/types";
import { AiError, type AiErrorCode } from "../../src/modules/ai/errors";
import type { AiRequest } from "../../src/modules/ai/provider";
import { linkAiWarnings } from "../../src/modules/kitchen/link/ai";
import { createLinkAi } from "../../src/modules/kitchen/link/ai-reader";
import { createLinkAiLimits } from "../../src/modules/kitchen/link/rate-limit";
import { createFakeAiProvider, fakeNamesAnswer, fakePageAnswer } from "../fixtures/fake-ai-provider";

const recipePage = `<html><head><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org", "@type": "Recipe", name: "Kotlety próbne", recipeYield: 2, totalTime: "PT40M",
  recipeIngredient: ["300 g mięsa mielonego", "1 jajko"], recipeInstructions: "Wymieszaj.\nSmaż.",
})}</script></head><body></body></html>`;

function dependencies(overrides: Partial<RecipeLinkHttpDependencies> = {}) {
  const deps: RecipeLinkHttpDependencies = {
    userId: vi.fn(async () => "ala"),
    isMember: vi.fn(async () => true),
    limits: createLinkLimits({ perUser: [{ max: 3, windowMs: 86_400_000 }] }),
    inFlight: createLinkInFlight(),
    fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/kotlety/", html: recipePage })),
    readers: recipePageReaders,
    findExisting: vi.fn(async () => ({})),
    log: vi.fn(),
    ...overrides,
  };
  return deps;
}

const body = (patch: Record<string, unknown> = {}) => ({ householdId: "dom-1", url: "https://przepisy.example/kotlety", ...patch });

function post(payload: unknown, headers: Record<string, string> = {}) {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return new Request("http://localhost:3000/przepisy/import/link", {
    method: "POST",
    body: text,
    headers: {
      origin: "http://localhost:3000", host: "localhost:3000", "sec-fetch-site": "same-origin",
      "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).byteLength), ...headers,
    },
  });
}

async function call(request: Request, deps: RecipeLinkHttpDependencies) {
  const response = await handleRecipeLinkPost(request, deps);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body: await response.json(), retryAfter: response.headers.get("retry-after") };
}

describe("POST /przepisy/import/link", () => {
  it("answers a draft for the form with the final address as the source", async () => {
    const deps = dependencies({ findExisting: vi.fn(async () => ({ byUrl: { id: "r-1", title: "Kotlety babci" } })) });
    const { status, body: result } = await call(post(body()), deps);
    expect(status).toBe(200);
    expect(result).toEqual({
      ok: true,
      recipe: {
        title: "Kotlety próbne", servings: 2, prepMinutes: 40, instructions: "Wymieszaj.\nSmaż.", sourceUrl: "https://przepisy.example/kotlety/",
        sourceBook: null, sourcePage: null,
        ingredients: [
          { quantity: 300, unit: "g", name: "mięsa mielonego", note: null, usuallyAtHome: false, shoppingName: null },
          { quantity: 1, unit: null, name: "jajko", note: null, usuallyAtHome: false, shoppingName: null },
        ],
      },
      warnings: [],
      existing: { byUrl: { id: "r-1", title: "Kotlety babci" } },
    });
    expect(deps.fetchPage).toHaveBeenCalledWith("https://przepisy.example/kotlety");
    expect(deps.findExisting).toHaveBeenCalledWith("ala", "dom-1", {
      urlKeys: new Set(["https://przepisy.example/kotlety"]), title: "Kotlety próbne",
    });
  });

  it("keeps the given link as the source when the final one does not fit the database", async () => {
    const deps = dependencies({ fetchPage: vi.fn(async () => ({ url: `https://przepisy.example/${"a".repeat(2100)}`, html: recipePage })) });
    expect((await call(post(body()), deps)).body.recipe.sourceUrl).toBe("https://przepisy.example/kotlety");
  });

  it.each([[{ origin: "https://evil.example" }], [{ "sec-fetch-site": "cross-site" }]])("refuses another site (%j) before the session", async (headers) => {
    const deps = dependencies();
    expect((await call(post(body(), headers), deps)).status).toBe(403);
    expect(deps.userId).not.toHaveBeenCalled();
  });

  it("asks to sign in without a session", async () => {
    const deps = dependencies({ userId: vi.fn(async () => null) });
    expect((await call(post(body()), deps)).status).toBe(401);
    expect(deps.fetchPage).not.toHaveBeenCalled();
  });

  it("refuses a body over 4 KiB by its declared size, and a body that is not JSON", async () => {
    const deps = dependencies();
    expect((await call(post(body(), { "content-length": String(linkMaxRequestBytes + 1) }), deps)).status).toBe(413);
    expect((await call(post("{"), deps)).status).toBe(400);
  });

  it.each([
    [{ householdId: "" }], [{ householdId: "zły/dom" }], [{ url: 7 }], [{ url: "" }], [{ url: "a".repeat(2001) }],
  ])("refuses the shape %j with 400, without the database", async (patch) => {
    const deps = dependencies();
    expect((await call(post(body(patch)), deps)).status).toBe(400);
    expect(deps.isMember).not.toHaveBeenCalled();
  });

  it.each([["http://127.0.0.1/admin", "blocked_address"], ["ftp://przepisy.example/", "invalid_url"], ["http://przepisy.example:8080/", "blocked_address"]])(
    "refuses the link %s before the database and the limits", async (url, code) => {
      const deps = dependencies();
      const { status, body: result } = await call(post(body({ url })), deps);
      expect(status).toBe(400);
      expect(result.code).toBe(code);
      expect(deps.isMember).not.toHaveBeenCalled();
      expect(deps.fetchPage).not.toHaveBeenCalled();
    },
  );

  it("refuses a household without membership before the limits and the fetch", async () => {
    const limits = { take: vi.fn(() => ({ allowed: true as const })) };
    const deps = dependencies({ isMember: vi.fn(async () => false), limits });
    expect((await call(post(body()), deps)).body).toEqual({ ok: false, error: linkMessages.unavailable });
    expect(limits.take).not.toHaveBeenCalled();
    expect(deps.fetchPage).not.toHaveBeenCalled();
  });

  it("counts every attempt, also failed ones, and answers 429 with Retry-After", async () => {
    const deps = dependencies({ fetchPage: vi.fn(async () => { throw new SafeFetchError("http_error", "404"); }) });
    for (let attempt = 0; attempt < 3; attempt += 1) expect((await call(post(body()), deps)).status).toBe(502);
    const refused = await call(post(body()), deps);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/^Wykorzystano dzienny limit wczytywania przepisów z linków\. Spróbuj ponownie za 24 godz\./);
    expect(Number(refused.retryAfter)).toBeGreaterThan(80_000);
    expect(deps.fetchPage).toHaveBeenCalledTimes(3);
  });

  it("allows two reads of one person at a time", async () => {
    let finish = () => {};
    const waiting = new Promise<void>((resolve) => { finish = resolve; });
    const deps = dependencies({ fetchPage: vi.fn(async () => { await waiting; return { url: "https://przepisy.example/k", html: recipePage }; }) });
    const first = call(post(body()), deps);
    const second = call(post(body()), deps);
    const third = await call(post(body()), deps);
    expect(third.status).toBe(429);
    expect(third.retryAfter).toBe("5");
    finish();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    // A refusal for being busy does not use up the daily limit (3): one more read fits.
    expect((await call(post(body()), deps)).status).toBe(200);
    expect((await call(post(body()), deps)).status).toBe(429);
  });

  it("answers 422 for a page without a recipe it can read", async () => {
    const deps = dependencies({ fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/", html: "<h1>Blog</h1>" })) });
    expect(await call(post(body()), deps)).toMatchObject({ status: 422, body: { ok: false, error: linkMessages.noRecipe, code: "no_recipe" } });
    expect(deps.findExisting).not.toHaveBeenCalled();
  });

  it("answers 422, not 500, when a reader throws, and logs only the code and host", async () => {
    const deps = dependencies({ readers: [vi.fn(async () => { throw new RangeError("Maximum call stack size exceeded"); })] });
    const { status, body: result } = await call(post(body({ url: "https://przepisy.example/k?token=sekret" })), deps);
    expect(status).toBe(422);
    expect(result).toEqual({ ok: false, error: linkMessages.noRecipe, code: "no_recipe" });
    expect(deps.log).toHaveBeenCalledWith("[przepis-z-linku] reader_error host=przepisy.example");
  });

  it("tries the readers in order and takes the first answer", async () => {
    const second = vi.fn(async () => null);
    const first = vi.fn(async () => null);
    const deps = dependencies({ readers: [first, ...recipePageReaders, second] });
    expect((await call(post(body()), deps)).status).toBe(200);
    expect(first).toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  it.each([
    ["timeout", 504], ["too_large", 502], ["not_html", 422], ["network", 502], ["blocked_address", 400], ["too_many_redirects", 502],
  ] as const)("answers a fetch error %s in Polish (%i) and logs only the code and host", async (code, status) => {
    const deps = dependencies({ fetchPage: vi.fn(async () => { throw new SafeFetchError(code, "szczegół techniczny"); }) });
    const { status: actual, body: result } = await call(post(body({ url: "https://przepisy.example/kotlety?token=sekret#x" })), deps);
    expect(actual).toBe(status);
    expect(result.code).toBe(code);
    expect(result.error).not.toMatch(/szczegół|sekret/);
    expect(deps.log).toHaveBeenCalledWith(`[przepis-z-linku] ${code} host=przepisy.example`);
  });
});

describe("POST /przepisy/import/link with AI", () => {
  const plainPage = `<html><head><meta property="og:title" content="Placki próbne"></head><body><nav>Menu</nav><article>
<h1>Placki próbne</h1><h2>Składniki</h2><ul><li>10 dag masła</li><li>3 jajka</li></ul><h2>Przygotowanie</h2><p>Smaż.</p></article></body></html>`;
  const pageAnswer = fakePageAnswer("Placki próbne", ["10 dag masła = masło", "3 jajka = jajka"]);

  /** A fake provider that answers a page read and shopping names; `fail` makes every request throw that code. */
  function withAi(html: string, options: { fail?: AiErrorCode; perUser?: number; page?: (request: AiRequest) => unknown } = {}) {
    const provider = createFakeAiProvider((request) => {
      if (options.fail) throw new AiError(options.fail, "HTTP 500 secret detail");
      if (request.output.name === "recipe_shopping_names") return fakeNamesAnswer(request, { "mięsa mielonego": "mięso mielone" });
      return options.page ? options.page(request) : pageAnswer;
    });
    const aiLimits = createLinkAiLimits({ perUser: [{ max: options.perUser ?? 5, windowMs: 86_400_000 }] });
    const deps = dependencies({
      fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/placki", html })),
      limits: createLinkLimits(),
      ai: createLinkAi(provider, aiLimits),
      signal: new AbortController().signal,
    });
    return { deps, provider };
  }

  it("reads a page without JSON-LD by AI: a draft with the AI warning and shopping names", async () => {
    const { deps, provider } = withAi(plainPage);
    const { status, body: result } = await call(post(body({ url: "https://przepisy.example/placki?utm=sekret" })), deps);
    expect(status).toBe(200);
    expect(result.warnings[0]).toBe(linkAiWarnings.aiRead);
    expect(result.recipe).toMatchObject({ title: "Placki próbne", servings: 4, sourceUrl: "https://przepisy.example/placki" });
    expect(result.recipe.ingredients.map(({ name, shoppingName }: { name: string; shoppingName: string | null }) => [name, shoppingName]))
      .toEqual([["masła", "masło"], ["jajka", null]]);
    // One request: the page's text and title, never the address, the person or the household.
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0].text).not.toMatch(/przepisy\.example|sekret|ala|dom-1|Menu/);
    expect(provider.requests[0].signal).toBeInstanceOf(AbortSignal);
    expect(provider.requests[0].signal).toBe(deps.signal);
  });

  it("adds shopping names to a JSON-LD recipe with one small request of the names only", async () => {
    const { deps, provider } = withAi(recipePage);
    const { status, body: result } = await call(post(body()), deps);
    expect(status).toBe(200);
    expect(result.warnings).toEqual([]);
    expect(result.recipe.ingredients.map(({ shoppingName }: { shoppingName: string | null }) => shoppingName)).toEqual(["mięso mielone", null]);
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0].output.name).toBe("recipe_shopping_names");
    expect(provider.requests[0].text).toBe("Składniki (2):\n1. mięsa mielonego\n2. jajko");
  });

  it("answers 422 as before when AI is off", async () => {
    const deps = dependencies({ fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/placki", html: plainPage })), ai: null });
    expect(await call(post(body()), deps)).toMatchObject({ status: 422, body: { error: linkMessages.noRecipe, code: "no_recipe" } });
  });

  it("answers 422 when the model finds no recipe on the page", async () => {
    const { deps } = withAi(plainPage, { page: () => ({ recipe: null }) });
    expect(await call(post(body()), deps)).toMatchObject({ status: 422, body: { error: linkMessages.aiNoRecipe, code: "no_recipe" } });
  });

  it("with the AI limit used up: JSON-LD without shopping names, a page without JSON-LD 429", async () => {
    const jsonLd = withAi(recipePage, { perUser: 1 });
    expect((await call(post(body()), jsonLd.deps)).body.recipe.ingredients[0].shoppingName).toBe("mięso mielone");
    const second = await call(post(body()), jsonLd.deps);
    expect(second.status).toBe(200);
    expect(second.body.recipe.ingredients.every(({ shoppingName }: { shoppingName: string | null }) => shoppingName === null)).toBe(true);
    expect(second.body.warnings).toEqual([linkAiWarnings.namesLimit]);
    expect(jsonLd.provider.requests).toHaveLength(1);

    const plain = withAi(plainPage, { perUser: 1 });
    expect((await call(post(body()), plain.deps)).status).toBe(200);
    const refused = await call(post(body()), plain.deps);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/^Wykorzystano dzienny limit odczytu przepisów przez AI\. Spróbuj ponownie za 24 godz\./);
    expect(Number(refused.retryAfter)).toBeGreaterThan(80_000);
    expect(plain.provider.requests).toHaveLength(1);
  });

  it("counts AI reads apart from the link limit: a refused link sends nothing to AI", async () => {
    const { deps, provider } = withAi(plainPage);
    deps.limits = createLinkLimits({ perUser: [{ max: 1, windowMs: 86_400_000 }] });
    expect((await call(post(body()), deps)).status).toBe(200);
    expect((await call(post(body()), deps)).status).toBe(429);
    expect(provider.requests).toHaveLength(1);
  });

  it.each([
    ["timeout", 504], ["provider", 502], ["invalid_response", 502], ["output_too_long", 502], ["input_too_long", 502], ["refused", 502],
  ] as const)("answers a failed AI read (%s) in Polish (%i), logging only provider, model, code and host", async (code, status) => {
    const { deps } = withAi(plainPage, { fail: code });
    const { status: actual, body: result } = await call(post(body({ url: "https://przepisy.example/placki?token=sekret" })), deps);
    expect(actual).toBe(status);
    expect(result).toEqual({ ok: false, error: linkAiErrorMessages[code], code: "ai_failed" });
    expect(result.error).not.toMatch(/HTTP|secret/);
    expect(deps.log).toHaveBeenCalledWith(`[przepis-z-linku] ai_error code=${code} provider=anthropic model=fake host=przepisy.example`);
  });

  it("keeps a JSON-LD recipe when the names request fails or does not fit, with a warning", async () => {
    const failing = withAi(recipePage, { fail: "timeout" });
    const failed = await call(post(body()), failing.deps);
    expect(failed.status).toBe(200);
    expect(failed.body.recipe.title).toBe("Kotlety próbne");
    expect(failed.body.warnings).toEqual([linkAiWarnings.namesFailed]);
    expect(failing.deps.log).toHaveBeenCalledWith("[przepis-z-linku] ai_names_error code=timeout provider=anthropic model=fake host=przepisy.example");

    const provider = createFakeAiProvider(() => ({ baseNames: ["mięso mielone"] }));
    const deps = dependencies({ ai: createLinkAi(provider, createLinkAiLimits()) });
    const mismatch = await call(post(body()), deps);
    expect(mismatch.body.recipe.ingredients.every(({ shoppingName }: { shoppingName: string | null }) => shoppingName === null)).toBe(true);
    expect(mismatch.body.warnings).toEqual([linkAiWarnings.namesFailed]);
  });

  describe("uses the AI limit only for a request that is really sent", () => {
    function counted(html: string, signal?: AbortSignal) {
      const provider = createFakeAiProvider((request) =>
        request.output.name === "recipe_shopping_names" ? fakeNamesAnswer(request, {}) : pageAnswer);
      // One AI request per person: a wasted one would refuse the next.
      const aiLimits = createLinkAiLimits({ perUser: [{ max: 1, windowMs: 86_400_000 }], instanceDaily: 1 });
      const take = vi.spyOn(aiLimits, "take");
      const deps = dependencies({
        fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/placki", html })),
        limits: createLinkLimits(), ai: createLinkAi(provider, aiLimits), signal,
      });
      return { deps, provider, take, aiLimits };
    }

    it("a page without text: 422, nothing sent, nothing counted", async () => {
      const { deps, provider, take, aiLimits } = counted("<html><body><script>render()</script><img src=a.jpg><nav>Menu</nav></body></html>");
      expect(await call(post(body()), deps)).toMatchObject({ status: 422, body: { error: linkMessages.noRecipe, code: "no_recipe" } });
      expect(take).not.toHaveBeenCalled();
      expect(provider.requests).toHaveLength(0);
      expect(aiLimits.take("ala").allowed).toBe(true);
    });

    it("a read the person has already stopped: nothing sent, nothing counted", async () => {
      const stopped = new AbortController();
      stopped.abort();
      for (const html of [plainPage, recipePage]) {
        const { deps, provider, take, aiLimits } = counted(html, stopped.signal);
        const { body: result } = await call(post(body()), deps);
        if (html === plainPage) expect(result).toEqual({ ok: false, error: linkAiErrorMessages.cancelled, code: "ai_failed" });
        else expect(result.warnings).toEqual([]);
        expect(take).not.toHaveBeenCalled();
        expect(provider.requests).toHaveLength(0);
        expect(aiLimits.take("ala").allowed).toBe(true);
      }
    });

    it("a JSON-LD recipe without ingredients: no names request, nothing counted", async () => {
      const empty = recipePage.replace('"recipeIngredient":["300 g mięsa mielonego","1 jajko"],', "");
      expect(empty).not.toContain("recipeIngredient");
      const { deps, provider, take } = counted(empty);
      expect((await call(post(body()), deps)).status).toBe(200);
      expect(take).not.toHaveBeenCalled();
      expect(provider.requests).toHaveLength(0);
    });
  });

  it("holds the read slot during the AI read and gives it back after a failure", async () => {
    const { deps } = withAi(plainPage, { fail: "provider" });
    const inFlight = createLinkInFlight({ perUser: 1 });
    deps.inFlight = inFlight;
    expect((await call(post(body()), deps)).status).toBe(502);
    const slot = inFlight.acquire("ala");
    expect(slot.allowed).toBe(true);
  });
});

describe("planLinkFill", () => {
  const draft: LinkRecipeDraft = {
    title: "Kotlety", servings: 2, prepMinutes: 40, instructions: "Smaż.", sourceUrl: "https://przepisy.example/k", sourceBook: null, sourcePage: null,
    ingredients: [{ quantity: 1, unit: null, name: "jajko", note: null, usuallyAtHome: false, shoppingName: null }],
  };
  const next = draftSnapshot(draft);

  it("fills an empty form completely", () => {
    const plan = planLinkFill(blankSnapshot, null, next);
    expect(plan.fill).toEqual(["title", "servings", "prepMinutes", "sourceUrl", "instructions", "ingredients"]);
    expect(plan.kept).toEqual([]);
    expect(plan.filled).toEqual(next);
  });

  it("keeps what the person typed and fills the rest", () => {
    const plan = planLinkFill({ ...blankSnapshot, title: "Moje kotlety", servings: "6" }, null, next);
    expect(plan.kept).toEqual(["title", "servings"]);
    expect(plan.fill).toEqual(["prepMinutes", "sourceUrl", "instructions", "ingredients"]);
    expect(plan.filled.title).toBe("");
    expect(linkFillMessage(plan.kept, 0)).toBe("Wypełniono pola z linku. Sprawdź je przed zapisem. Pola zmienione przez Ciebie zostały bez zmian: nazwa, porcje.");
  });

  it("replaces an untouched earlier read, but not a field changed after it", () => {
    const first = planLinkFill(blankSnapshot, null, next);
    const other = draftSnapshot({ ...draft, title: "Gulasz", instructions: "Duś." });
    const plan = planLinkFill({ ...first.filled, instructions: "Smaż na maśle." }, first.filled, other);
    expect(plan.fill).toContain("title");
    expect(plan.kept).toEqual(["instructions"]);
    expect(plan.filled.title).toBe("Gulasz");
  });
});
