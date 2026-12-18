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
import { createRecipe, findRecipeLinkMatches, KitchenAccessError } from "../../src/modules/kitchen/recipes";

// The Route Handler's logic end to end: real sessions, membership and recipes in Postgres, a real HTTP request
// to a local test server. The server stands in for a made-up public host through the fetch's test seam (the
// resolver answers a public address, the transport connects to localhost); the address check itself is not
// replaced. The pages are made up.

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
});
