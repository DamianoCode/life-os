import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { fetchPublicPage, requestPinned, type ResolveHost, type Transport } from "../../src/lib/safe-fetch";
import { handleRecipeLinkPost, type RecipeLinkHttpDependencies } from "../../src/modules/kitchen/link/http";
import { createLinkInFlight, createLinkLimits } from "../../src/modules/kitchen/link/rate-limit";
import { recipePageReaders } from "../../src/modules/kitchen/link/readers";
import { createRecipe, findRecipeLinkMatches, getRecipe, KitchenAccessError } from "../../src/modules/kitchen/recipes";
import { AiError } from "../../src/modules/ai/errors";
import { linkAiWarnings } from "../../src/modules/kitchen/link/ai";
import { createLinkAi } from "../../src/modules/kitchen/link/ai-reader";
import { createLinkAiLimits } from "../../src/modules/kitchen/link/rate-limit";
import { parseRecipeForm } from "../../src/modules/kitchen/recipe-form";
import { createFakeAiProvider, fakeNamesAnswer, fakePageAnswer } from "../fixtures/fake-ai-provider";

// The Route Handler's logic end to end: real sessions, membership and recipes in Postgres, a real HTTP request
// to a local test server. The server stands in for a made-up public host through the fetch's test seam (the
// resolver answers a public address, the transport connects to localhost); the address check itself is not
// replaced. The pages are made up. AI is a fake provider (`tests/fixtures/fake-ai-provider.ts`): no request leaves the machine.

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, cookie };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({ headers: new Headers({ cookie: owner.cookie }), body: { name: "Przepis z linku", slug: randomUUID() } });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

const recipePage = (title: string) => `<!doctype html><html><head><meta charset="utf-8">
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "Blog próbny" },
    {
      "@type": ["Recipe"], name: title, recipeYield: ["3", "3 porcje"], prepTime: "PT10M", cookTime: "PT25M",
      recipeIngredient: ["250 g makaronu", "2 ząbki czosnku", "oliwa do smażenia"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Ugotuj makaron." }, { "@type": "HowToStep", text: "Wymieszaj z czosnkiem." }],
    },
  ],
})}</script></head><body><p>Treść wpisu.</p></body></html>`;

describe("POST /przepisy/import/link", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let server: Server;
  let port: number;
  let pages: Record<string, { status: number; headers: Record<string, string>; body: string }> = {};

  beforeAll(async () => {
    [owner, stranger] = await Promise.all([account("Ola testowa"), account("Obcy testowy")]);
    home = await household(owner);
    server = createServer((request, response) => {
      const page = pages[`${request.headers.host}${request.url}`] ?? { status: 404, headers: { "content-type": "text/html" }, body: "brak" };
      response.writeHead(page.status, page.headers);
      response.end(page.body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  }, 30_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  const html = (body: string) => ({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body });
  const publicDns: ResolveHost = vi.fn(async (host: string) => [{ address: host === "wewnetrzny.test" ? "10.1.2.3" : "93.184.216.34", family: 4 as const }]);
  const localTransport: Transport = (request) => requestPinned({ ...request, address: "127.0.0.1", family: 4 }, { port });

  function dependencies(overrides: Partial<RecipeLinkHttpDependencies> = {}): RecipeLinkHttpDependencies {
    return {
      userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
      isMember: (userId, householdId) => asUser(userId, async (tx) => {
        const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
        return rows[0]?.member === true;
      }, { accessMode: "read only" }),
      limits: createLinkLimits(),
      inFlight: createLinkInFlight(),
      fetchPage: (url) => fetchPublicPage(url, { resolve: publicDns, transport: localTransport }),
      readers: recipePageReaders,
      findExisting: (userId, householdId, query) => findRecipeLinkMatches(userId, householdId, query).catch((error: unknown) => {
        if (error instanceof KitchenAccessError) return {};
        throw error;
      }),
      log: () => {},
      ...overrides,
    };
  }

  function post(cookie: string, payload: unknown) {
    const text = JSON.stringify(payload);
    return new Request("http://localhost:3000/przepisy/import/link", {
      method: "POST",
      body: text,
      headers: {
        origin: "http://localhost:3000", host: "localhost:3000", "sec-fetch-site": "same-origin", cookie,
        "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).byteLength),
      },
    });
  }

  async function call(cookie: string, payload: unknown, deps = dependencies()) {
    const response = await handleRecipeLinkPost(post(cookie, payload), deps);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return { status: response.status, body: await response.json(), retryAfter: response.headers.get("retry-after") };
  }

  it("reads the recipe of a page after a redirect, with the final address as the source", async () => {
    const tag = randomUUID().slice(0, 8);
    pages[`blog-probny.test/stary-${tag}`] = { status: 301, headers: { location: `/makaron-${tag}/` }, body: "" };
    pages[`blog-probny.test/makaron-${tag}/`] = html(recipePage(`Makaron z czosnkiem ${tag}`));
    const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/stary-${tag}` });
    expect(status).toBe(200);
    expect(body.recipe).toMatchObject({
      title: `Makaron z czosnkiem ${tag}`, servings: 3, prepMinutes: 35, sourceUrl: `http://blog-probny.test/makaron-${tag}/`,
      instructions: "Ugotuj makaron.\nWymieszaj z czosnkiem.",
    });
    expect(body.recipe.ingredients.map(({ name }: { name: string }) => name)).toEqual(["makaronu", "ząbki czosnku", "oliwa"]);
    expect(body.existing).toEqual({});
  });

  it("points to a recipe the household already has from the same link, and one with the same title", async () => {
    const tag = randomUUID().slice(0, 8);
    pages[`blog-probny.test/zupa-${tag}`] = html(recipePage(`Zupa ${tag}`));
    const saved = await createRecipe(owner.id, home, {
      title: `Zupa babci ${tag}`, servings: 4, instructions: "", ingredients: [],
      sourceUrl: `http://BLOG-PROBNY.test/zupa-${tag}/#komentarze`,
    });
    const sameTitle = await createRecipe(owner.id, home, { title: `zupa ${tag}`, servings: 2, instructions: "", ingredients: [] });
    const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/zupa-${tag}` });
    expect(status).toBe(200);
    expect(body.existing).toEqual({
      byUrl: { id: saved, title: `Zupa babci ${tag}` },
      byTitle: { id: sameTitle, title: `zupa ${tag}` },
    });
  });

  it("answers 422 for a page without a recipe in JSON-LD", async () => {
    pages["blog-probny.test/o-mnie"] = html("<html><body><h1>O mnie</h1><p>Lubię gotować.</p></body></html>");
    const { status, body } = await call(owner.cookie, { householdId: home, url: "http://blog-probny.test/o-mnie" });
    expect(status).toBe(422);
    expect(body).toEqual({ ok: false, error: "Na tej stronie nie znalazłem przepisu w formacie, który umiem odczytać. Dodaj go ręcznie.", code: "no_recipe" });
  });

  it("refuses a household of which the person is not a member, before fetching", async () => {
    const transport = vi.fn(localTransport);
    const { status } = await call(stranger.cookie, { householdId: home, url: "http://blog-probny.test/o-mnie" },
      dependencies({ fetchPage: (url) => fetchPublicPage(url, { resolve: publicDns, transport }) }));
    expect(status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
  });

  it("refuses a host that resolves to a private address, also through the seam", async () => {
    const { status, body } = await call(owner.cookie, { householdId: home, url: "http://wewnetrzny.test/panel" });
    expect(status).toBe(400);
    expect(body.code).toBe("blocked_address");
  });

  it("answers 429 with Retry-After once the person's daily links are used up", async () => {
    pages["blog-probny.test/limit"] = html(recipePage("Limit"));
    const deps = dependencies({ limits: createLinkLimits({ perUser: [{ max: 2, windowMs: 86_400_000 }] }) });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await call(owner.cookie, { householdId: home, url: "http://blog-probny.test/limit" }, deps)).status).toBe(200);
    }
    const refused = await call(owner.cookie, { householdId: home, url: "http://blog-probny.test/limit" }, deps);
    expect(refused.status).toBe(429);
    expect(Number(refused.retryAfter)).toBeGreaterThan(0);
  });

  it("asks to sign in without a session", async () => {
    expect((await call("", { householdId: home, url: "http://blog-probny.test/o-mnie" })).status).toBe(401);
  });

  describe("with AI", () => {
    // Shaped like a blog without schema.org/Recipe data: menu, the post, comments, footer.
    const plainPage = (title: string) => `<!doctype html><html><head><meta charset="utf-8"><meta property="og:title" content="${title}"></head>
<body><header><nav><a href="/">Start</a><a href="/ciasta">Ciasta</a></nav></header><div class="post"><h1>${title}</h1>
<h2>Składniki</h2><ul><li>10 dag masła</li><li>2 ząbki czosnku</li><li>3 jajka</li></ul><h2>Przygotowanie</h2><p>Wymieszaj.</p><p>Smaż.</p></div>
<div id="comments"><p>Super przepis!</p></div><footer>© Blog próbny</footer></body></html>`;
    const names = { makaronu: "makaron", "ząbki czosnku": "czosnek", oliwa: "oliwa" };

    function withAi(options: { fail?: boolean; perUser?: number } = {}) {
      const provider = createFakeAiProvider((request) => {
        if (options.fail) throw new AiError("provider", "HTTP 503");
        if (request.output.name === "recipe_shopping_names") return fakeNamesAnswer(request, names);
        const title = /^Tytuł strony: (.+)$/m.exec(request.text ?? "")?.[1] ?? "?";
        return fakePageAnswer(title, ["10 dag masła = masło", "2 ząbki czosnku = czosnek", "3 jajka = jajka"]);
      });
      const ai = createLinkAi(provider, createLinkAiLimits({ perUser: [{ max: options.perUser ?? 10, windowMs: 86_400_000 }] }));
      return { provider, deps: dependencies({ ai }) };
    }

    it("reads a page without JSON-LD by AI into a draft with the AI warning, and the form saves its shopping names", async () => {
      const tag = randomUUID().slice(0, 8);
      pages[`blog-probny.test/placki-${tag}?ref=sekret`] = html(plainPage(`Placki ${tag}`));
      const { provider, deps } = withAi();
      const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/placki-${tag}?ref=sekret` }, deps);
      expect(status).toBe(200);
      expect(body.warnings[0]).toBe(linkAiWarnings.aiRead);
      expect(body.recipe).toMatchObject({ title: `Placki ${tag}`, sourceUrl: `http://blog-probny.test/placki-${tag}?ref=sekret`, instructions: "Wymieszaj.\nSmaż." });
      // Only the page's main text and title went to the provider.
      expect(provider.requests).toHaveLength(1);
      expect(provider.requests[0].text).toBe(`Tytuł strony: Placki ${tag}\n\nTreść strony:\n\nPlacki ${tag}\nSkładniki\n10 dag masła\n2 ząbki czosnku\n3 jajka\nPrzygotowanie\nWymieszaj.\nSmaż.`);

      // The form sends the rows as JSON (`recipe-form.tsx`); the save keeps the shopping name.
      const form = new FormData();
      form.set("title", body.recipe.title);
      form.set("servings", String(body.recipe.servings));
      form.set("instructions", body.recipe.instructions);
      form.set("ingredients", JSON.stringify(body.recipe.ingredients.map(({ quantity, ...row }: { quantity: number | null }) => ({ ...row, quantity: quantity === null ? "" : String(quantity) }))));
      const input = parseRecipeForm(form);
      if (!input.success) throw new Error(JSON.stringify(input.fieldErrors));
      const saved = await getRecipe(owner.id, await createRecipe(owner.id, home, input.data));
      expect(saved.ingredients.map(({ name, shoppingName }) => [name, shoppingName])).toEqual([["masła", "masło"], ["ząbki czosnku", null], ["jajka", null]]);
    });

    it("adds shopping names to a JSON-LD recipe from a second, small request", async () => {
      const tag = randomUUID().slice(0, 8);
      pages[`blog-probny.test/makaron-ai-${tag}`] = html(recipePage(`Makaron ${tag}`));
      const { provider, deps } = withAi();
      const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/makaron-ai-${tag}` }, deps);
      expect(status).toBe(200);
      expect(body.warnings).toEqual([]);
      expect(body.recipe.ingredients.map(({ name, shoppingName }: { name: string; shoppingName: string | null }) => [name, shoppingName]))
        .toEqual([["makaronu", "makaron"], ["ząbki czosnku", null], ["oliwa", null]]);
      expect(provider.requests.map(({ text }) => text)).toEqual(["Składniki (3):\n1. makaronu\n2. ząbki czosnku\n3. oliwa"]);
    });

    it("answers 422 as in step 1 when AI is off", async () => {
      const tag = randomUUID().slice(0, 8);
      pages[`blog-probny.test/bez-ai-${tag}`] = html(plainPage(`Bez AI ${tag}`));
      const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/bez-ai-${tag}` }, dependencies({ ai: null }));
      expect(status).toBe(422);
      expect(body.code).toBe("no_recipe");
    });

    it("with the AI limit used up: JSON-LD without shopping names, a page without JSON-LD gets 429", async () => {
      const tag = randomUUID().slice(0, 8);
      pages[`blog-probny.test/jsonld-${tag}`] = html(recipePage(`Limit AI ${tag}`));
      pages[`blog-probny.test/zwykla-${tag}`] = html(plainPage(`Zwykła ${tag}`));
      const { provider, deps } = withAi({ perUser: 1 });
      expect((await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/jsonld-${tag}` }, deps)).body.recipe.ingredients[0].shoppingName).toBe("makaron");
      const plain = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/jsonld-${tag}` }, deps);
      expect(plain.status).toBe(200);
      expect(plain.body.recipe.ingredients.map(({ shoppingName }: { shoppingName: string | null }) => shoppingName)).toEqual([null, null, null]);
      expect(plain.body.warnings).toEqual([linkAiWarnings.namesLimit]);
      const refused = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/zwykla-${tag}` }, deps);
      expect(refused.status).toBe(429);
      expect(refused.body.error).toMatch(/^Wykorzystano dzienny limit odczytu przepisów przez AI\./);
      expect(Number(refused.retryAfter)).toBeGreaterThan(0);
      expect(provider.requests).toHaveLength(1);
    });

    it("answers a provider error with a Polish message without its details", async () => {
      const tag = randomUUID().slice(0, 8);
      pages[`blog-probny.test/blad-${tag}`] = html(plainPage(`Błąd ${tag}`));
      const log = vi.fn();
      const { deps } = withAi({ fail: true });
      const { status, body } = await call(owner.cookie, { householdId: home, url: `http://blog-probny.test/blad-${tag}` }, { ...deps, log });
      expect(status).toBe(502);
      expect(body).toEqual({ ok: false, error: "Nie udało się odczytać przepisu przez AI. Spróbuj ponownie później albo dodaj go ręcznie.", code: "ai_failed" });
      expect(log).toHaveBeenCalledWith("[przepis-z-linku] ai_error code=provider provider=anthropic model=fake host=blog-probny.test");
    });
  });
});
