import { describe, expect, it, vi } from "vitest";
import { SafeFetchError } from "../../src/lib/safe-fetch";
import { blankSnapshot, draftSnapshot, linkFillMessage, planLinkFill } from "../../src/app/_recipes/recipe-link-fill";
import { handleRecipeLinkPost, type RecipeLinkHttpDependencies } from "../../src/modules/kitchen/link/http";
import { linkMaxRequestBytes } from "../../src/modules/kitchen/link/limits";
import { createLinkInFlight, createLinkLimits } from "../../src/modules/kitchen/link/rate-limit";
import { recipePageReaders } from "../../src/modules/kitchen/link/readers";
import { linkMessages } from "../../src/modules/kitchen/link/request";
import type { LinkRecipeDraft } from "../../src/modules/kitchen/link/types";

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
          { quantity: 300, unit: "g", name: "mięsa mielonego", note: null, usuallyAtHome: false },
          { quantity: 1, unit: null, name: "jajko", note: null, usuallyAtHome: false },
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

  it("reads microdata when the page has no JSON-LD", async () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">Placki z mikrodanych</h1>
<ul><li itemprop="recipeIngredient">2 jajka</li></ul><div itemprop="recipeInstructions"><p>Smaż.</p></div></div>`;
    const deps = dependencies({ fetchPage: vi.fn(async () => ({ url: "https://przepisy.example/placki", html })) });
    const { status, body: result } = await call(post(body()), deps);
    expect(status).toBe(200);
    expect(result.recipe).toMatchObject({ title: "Placki z mikrodanych", instructions: "Smaż." });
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

describe("planLinkFill", () => {
  const draft: LinkRecipeDraft = {
    title: "Kotlety", servings: 2, prepMinutes: 40, instructions: "Smaż.", sourceUrl: "https://przepisy.example/k", sourceBook: null, sourcePage: null,
    ingredients: [{ quantity: 1, unit: null, name: "jajko", note: null, usuallyAtHome: false }],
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
