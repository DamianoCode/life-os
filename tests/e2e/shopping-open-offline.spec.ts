import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "./test";
import { httpRelay, startExtraServer } from "./extra-server";
import { add, boughtHeading, expectOnServer, item, line, listUrl, openList, signup, tick } from "./shopping-list";

// The other specs block the service worker (playwright.config.ts).
test.use({ serviceWorkers: "allow" });

const offlineHeading = (page: Page) => page.getByRole("heading", { name: "Bez połączenia", exact: true });
const savedPage = (page: Page) => page.locator(".offline-list");
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());
const savedList = (page: Page) => page.evaluate(async () => (await caches.match("/zakupy/zapisana-lista"))?.json() ?? null);

/** The list and the page that opens it are on the device. */
async function savedForOffline(page: Page, count: number) {
  // The first worker is registered only after 2 s on one page (offline-setup.tsx).
  const slowly = { timeout: 15_000 };
  await expect.poll(async () => (await savedList(page))?.items.length, slowly).toBe(count);
  await expect.poll(async () => (await cacheNames(page)).filter((name) => name.startsWith("life-os-bez-sieci-")).length, slowly).toBeGreaterThan(0);
}

/** Every Content Security Policy violation in the context, also on the saved page. */
async function collectViolations(context: BrowserContext) {
  const violations: string[] = [];
  await context.exposeFunction("reportViolation", (text: string) => { violations.push(text); });
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void (window as unknown as { reportViolation: (text: string) => void }).reportViolation(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return violations;
}

test("lista otwiera się bez sieci z zimnego startu, przyjmuje zmiany i wysyła je po powrocie", async ({ page, context }) => {
  test.setTimeout(120_000);
  const violations = await collectViolations(context);
  await page.setViewportSize({ width: 360, height: 780 });
  const { householdId } = await openList(page, ["mleko 1 l", "chleb", "masło"]);
  await tick(page, "masło");
  await savedForOffline(page, 3);
  await expect.poll(async () => (await savedList(page)).items.filter(({ checked }: { checked: boolean }) => checked).length).toBe(1);
  await page.close();
  await context.setOffline(true);

  const cold = await context.newPage();
  await cold.setViewportSize({ width: 360, height: 780 });
  const errors: string[] = [];
  // What WebKit says about work cut off by leaving a page.
  cold.on("pageerror", ({ message }) => { if (message !== "Context is stopped") errors.push(message); });
  await cold.goto(listUrl(householdId));
  await expect(savedPage(cold).getByRole("heading", { name: "Zakupy", exact: true })).toBeVisible();
  await expect(cold.getByText(/^Dom bez zasięgu · lista z \d\d:\d\d$/)).toBeVisible();
  await expect(line(cold).getByRole("status")).toHaveText(/^Bez połączenia · lista z \d\d:\d\d$/);
  await expect(boughtHeading(cold, 1)).toBeVisible();
  await tick(cold, "chleb");
  await add(cold, "jogurt 4");
  await tick(cold, "jogurt, 4");
  await add(cold, "mleko 2 l");
  await expect(item(cold, "mleko, 3 l")).toBeVisible();
  await expect(line(cold).getByRole("status")).toHaveText("Bez połączenia · 4 zmiany czekają");
  expect(await cold.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await test.step("Odświeżenie i adres bez gospodarstwa pokazują to samo", async () => {
    await cold.reload();
    await expect(boughtHeading(cold, 3)).toBeVisible();
    await expect(item(cold, "mleko, 3 l")).toBeVisible();
    await cold.goto("/zakupy");
    await expect(boughtHeading(cold, 3)).toBeVisible();
  });

  await test.step("Edycja z zapisanej strony mówi o błędzie", async () => {
    await cold.getByRole("button", { name: "Edytuj: mleko" }).click();
    const editor = cold.getByRole("form", { name: "Edytuj pozycję mleko" });
    await expect(editor.getByLabel("Ilość")).toHaveValue("1");
    await editor.getByRole("button", { name: "Zapisz" }).click();
    await expect(editor.getByRole("alert")).toHaveText(/Nie udało się połączyć z serwerem/);
    await editor.getByRole("button", { name: "Anuluj" }).click();
  });

  await context.setOffline(false);
  // The server's page again, by itself, with nothing left to send.
  await expect(cold.locator(".shell-sidebar")).toHaveCount(1, { timeout: 60_000 });
  await expect(savedPage(cold)).toHaveCount(0);
  await expect(boughtHeading(cold, 3)).toBeVisible();
  await expect(item(cold, "mleko, 3 l")).toBeVisible();
  await expect(cold.locator(".shopping-row-waiting")).toHaveCount(0);
  await expectOnServer(context, householdId, 3);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("pierwszy worker rejestruje się dopiero na stronie, która zostaje otwarta", async ({ page, context }) => {
  // WebKit: a page left right after the first `register()` can block every later one for good.
  await context.addInitScript(() => {
    const container = navigator.serviceWorker;
    const register = container.register.bind(container);
    container.register = (...options) => {
      sessionStorage.setItem("rejestracje", `${sessionStorage.getItem("rejestracje") ?? ""}${location.pathname} ${Math.round(performance.now())};`);
      return register(...options);
    };
  });
  const calls = () => page.evaluate(() => (sessionStorage.getItem("rejestracje") ?? "").split(";").filter(Boolean).map((call) => call.split(" ")));
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", `offline-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  // The sign-in page has no frame of the app; the next one stays open.
  await expect.poll(async () => (await calls()).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const [[path, after]] = await calls();
  expect(path).toBe("/");
  expect(Number(after)).toBeGreaterThanOrEqual(2_000);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state), { timeout: 15_000 }).toBe("activated");
  // With a worker in place its new version is looked for at once.
  await page.goto("/konto");
  await expect.poll(async () => (await calls()).some(([address, time]) => address === "/konto" && Number(time) < 2_000)).toBe(true);
});

test("inne adresy bez sieci mówią o braku połączenia i prowadzą do listy, a po powrocie sieci działają", async ({ page, context }) => {
  test.setTimeout(120_000);
  const violations = await collectViolations(context);
  await page.setViewportSize({ width: 360, height: 780 });
  const { householdId } = await openList(page, ["mleko"]);
  await savedForOffline(page, 1);
  await context.setOffline(true);
  for (const address of ["/", "/budzet", "/przepisy/nowy", `/przepisy?dom=${householdId}`, "/zakupy?dom=inne-gospodarstwo"]) {
    await page.goto(address);
    await expect(offlineHeading(page)).toBeVisible();
    await expect(page.getByText(/zapisana lista zakupów \(Dom bez zasięgu, lista z \d\d:\d\d\)/)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(address.split("?")[0]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.goto("/");
  await page.getByRole("link", { name: "Spróbuj ponownie" }).click();
  await expect(offlineHeading(page)).toBeVisible();
  await page.getByRole("link", { name: "Otwórz listę zakupów" }).click();
  await expect(savedPage(page)).toBeVisible();
  await expect(item(page, "mleko")).toBeVisible();
  await page.goBack();
  await expect(offlineHeading(page)).toBeVisible();
  // Signing in is not the worker's business.
  const other = await context.newPage();
  await expect(other.goto("/logowanie")).rejects.toThrow();
  await other.close();

  await page.goto("/");
  await expect(offlineHeading(page)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible({ timeout: 60_000 });
  await page.goto("/budzet");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(offlineHeading(page)).toHaveCount(0);
  expect(violations).toEqual([]);
});

test("na urządzeniu zostaje tylko lista i pliki statyczne", async ({ page }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  await tick(page, "chleb");
  await page.locator("#shopping-settle summary").filter({ hasText: "Zapisz wydatek" }).click();
  await page.getByLabel("Kwota w PLN").fill("8,75");
  await page.getByRole("button", { name: "Zapisz wydatek" }).last().click();
  await expect(page.getByText("Zapisano wydatek i rozliczono 1 pozycję.")).toBeVisible();
  await expect.poll(async () => (await savedList(page))?.items.some(({ settled }: { settled: boolean }) => settled), { timeout: 20_000 }).toBe(true);
  await page.goto("/budzet");
  await page.goto("/konto");
  const saved = await page.evaluate(async () => {
    const entries: [string, string][] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const { pathname } = new URL(request.url);
        entries.push([pathname, /\.woff2$/.test(pathname) ? "" : await (await cache.match(request))!.text()]);
      }
    }
    return entries;
  });
  const rest = saved.filter(([path]) => !path.startsWith("/_next/static/") && !path.startsWith("/fonts/")).map(([path]) => path);
  expect([...new Set(rest)].sort()).toEqual(["/bez-sieci", "/zakupy/zapisana-lista"]);
  for (const [path, text] of saved) {
    if (path === "/zakupy/zapisana-lista" || path === "/bez-sieci") {
      for (const secret of ["Iga testowa", "example.test", "Zakupy spożywcze", "8,75"]) expect(text, path).not.toContain(secret);
      // The amount as a value of its own: random ids and times may contain the same digits ("…-475fc31e8756").
      expect(text, path).not.toMatch(/(?<![\w-])875(?![\w-])/);
    }
    if (path === "/bez-sieci") expect(text).not.toContain(householdId);
  }
});

test("wylogowanie, inne konto i wygasła sesja: zapisanej listy nie zobaczy nikt inny", async ({ page, context }) => {
  test.setTimeout(90_000);
  const { householdId, email, password } = await openList(page, ["mleko"]);
  await savedForOffline(page, 1);
  /** Leaves the saved page first: it would go back to the server by itself. */
  const online = async () => {
    await page.goto("about:blank");
    await context.setOffline(false);
  };

  await test.step("Wygasła sesja nie zastępuje listy stroną logowania", async () => {
    const cookies = await context.cookies();
    await context.clearCookies();
    await page.goto(listUrl(householdId));
    await expect(page).toHaveURL(/\/logowanie/);
    await context.setOffline(true);
    await page.goto(listUrl(householdId));
    await expect(item(page, "mleko")).toBeVisible();
    await online();
    await context.addCookies(cookies);
  });

  await test.step("Wylogowanie usuwa listę", async () => {
    await page.goto(listUrl(householdId));
    await savedForOffline(page, 1);
    await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
    await expect(page).toHaveURL(/\/logowanie$/);
    expect(await savedList(page)).toBeNull();
    await context.setOffline(true);
    await page.goto(listUrl(householdId));
    await expect(offlineHeading(page)).toBeVisible();
    await expect(page.getByRole("link", { name: "Otwórz listę zakupów" })).toHaveCount(0);
    await online();
  });

  await test.step("Po wygasłej sesji loguje się inne konto", async () => {
    await page.goto("/logowanie");
    await page.getByLabel("Adres e-mail").fill(email);
    await page.getByLabel("Hasło").fill(password);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    await page.goto(listUrl(householdId));
    await savedForOffline(page, 1);
    await context.clearCookies();
    await page.goto("/logowanie");
    await signup(page, "Olek testowy", `offline-${randomUUID()}@example.test`);
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    expect(await savedList(page)).toBeNull();
    // Someone else's address with the connection, then without it.
    await page.goto(listUrl(householdId));
    await expect(page.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();
    await context.setOffline(true);
    await page.goto(listUrl(householdId));
    await expect(offlineHeading(page)).toBeVisible();
    await expect(page.getByText("mleko")).toHaveCount(0);
    await context.setOffline(false);
  });
});

test("utrata członkostwa usuwa zapisaną listę przy następnej wizycie", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko"]);
  await savedForOffline(page, 1);
  // As if this list came from a household the person is no longer in.
  await page.goto("/konto");
  await page.evaluate(async () => {
    const cache = await caches.open("life-os-lista");
    const saved = await (await cache.match("/zakupy/zapisana-lista"))!.json();
    await cache.put("/zakupy/zapisana-lista", Response.json({ ...saved, householdId: "dawne-gospodarstwo" }));
  });
  await page.goto("/zadania");
  await expect.poll(() => savedList(page)).toBeNull();
  await context.setOffline(true);
  await page.goto("/zakupy?dom=dawne-gospodarstwo");
  await expect(offlineHeading(page)).toBeVisible();
  expect(householdId).toBeTruthy();
});

test("słaba sieć, serwer w trakcie wdrożenia, nowa wersja i wyłącznik", async ({ page, browserName }) => {
  test.setTimeout(150_000);
  const relay = await httpRelay();
  const environment = { BETTER_AUTH_URL: relay.url, REGISTRATION_OPEN: "true", LIFE_OS_DISABLE_RATE_LIMIT: "1" };
  let server = await startExtraServer(environment);
  relay.target = server.url;
  try {
    await page.goto(`${relay.url}/logowanie`);
    await signup(page, "Iga testowa", `offline-${randomUUID()}@example.test`);
    await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
    await page.goto(`${relay.url}/gospodarstwo`);
    await page.getByLabel("Nazwa gospodarstwa").fill("Dom wdrożeń");
    await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
    await expect(page).toHaveURL(/\/\?dom=/);
    const list = `${relay.url}${listUrl(new URL(page.url()).searchParams.get("dom")!)}`;
    await page.goto(list);
    await add(page, "mleko");
    await expect(page.locator(".shopping-row-waiting")).toHaveCount(0);
    await savedForOffline(page, 1);
    let loads = 0;
    page.on("domcontentloaded", () => { loads += 1; });

    await test.step("Link udostępniony z telefonu dochodzi do serwera bez workera", async () => {
      // `autoReadAllowed` goes by these headers, and a worker's own request has others.
      const seen: Record<string, unknown>[] = [];
      relay.answer = ({ url, headers }) => {
        if (url === "/przepisy/nowy") seen.push({ site: headers["sec-fetch-site"], mode: headers["sec-fetch-mode"], dest: headers["sec-fetch-dest"] });
        return false;
      };
      expect((await page.goto(`${relay.url}/przepisy/nowy`))!.fromServiceWorker()).toBe(false);
      // More than one when WebKit cut the first off and `goto` (test.ts) asked again.
      expect(seen.length).toBeGreaterThan(0);
      for (const headers of seen) expect(headers).toEqual({ site: "none", mode: "navigate", dest: "document" });
      relay.answer = undefined;
    });

    await test.step("Lista bez odpowiedzi przez 4 s otwiera się z urządzenia i nie przeładowuje się w kółko", async () => {
      await page.goto(list);
      await expect(item(page, "mleko")).toBeVisible();
      relay.answer = async ({ url, method }) => {
        if (method === "GET" && url!.startsWith("/zakupy?")) await new Promise((resolve) => setTimeout(resolve, 7_000));
        return false;
      };
      // Saved, but the list read after it does not come: the answer is still kept on the device when the list opens again.
      // The saved list then used to reload itself at once and take another 4 s (CI run 52281214702).
      await add(page, "chleb");
      await expect(item(page, "chleb")).toBeVisible();
      await expect(page.locator(".shopping-row-waiting")).toHaveCount(0);
      expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes(":zapisane:")).length)).toBe(1);
      const started = Date.now();
      await page.goto(list);
      await expect(savedPage(page)).toBeVisible();
      expect(Date.now() - started).toBeLessThan(6_500);
      // Everything else answers, so the page tries on its own after 15 s, and again only 30 s later.
      loads = 0;
      await page.waitForTimeout(40_000);
      expect(loads).toBe(1);
      await expect(page.getByRole("button", { name: "Odśwież listę" })).toBeVisible();
      await expect(savedPage(page)).toBeVisible();
      relay.answer = undefined;
      await page.getByRole("button", { name: "Odśwież listę" }).click();
      await expect(savedPage(page)).toHaveCount(0);
      await expect(item(page, "mleko")).toBeVisible();
    });

    await test.step("502 z proxy otwiera zapisaną listę", async () => {
      relay.answer = ({ url }, response) => {
        if (!url!.startsWith("/zakupy?")) return false;
        response.writeHead(502, { "Content-Type": "text/plain" }).end("Bad Gateway");
        return true;
      };
      await page.goto(list);
      await expect(item(page, "mleko")).toBeVisible();
      await expect(savedPage(page)).toBeVisible();
      relay.answer = undefined;
    });

    await test.step("Stary worker i stare pliki po wdrożeniu nie dają białej strony", async () => {
      await page.goto(list);
      await expect(savedPage(page)).toHaveCount(0);
      // Another deployment: another offline page, another worker, and the offline page's old files gone from the server.
      const saved = await page.evaluate(async () => {
        const names = (await caches.keys()).filter((name) => name.startsWith("life-os-bez-sieci-")).sort();
        return (await (await caches.open(names.at(-1)!)).keys()).map(({ url }) => new URL(url).pathname);
      });
      const gone = saved.filter((path) => path.startsWith("/_next/static/"));
      relay.answer = async ({ url }, response) => {
        if (gone.includes(url!.split("?")[0])) {
          response.writeHead(404).end();
          return true;
        }
        return false;
      };
      relay.cut();
      await page.goto(list);
      await expect(savedPage(page)).toBeVisible();
      await expect(item(page, "mleko")).toBeVisible();

      // The new version replaces the saved page; one previous stays, the rest is removed.
      relay.down = false;
      let version = 0;
      relay.answer = async ({ url }, response) => {
        if (url !== "/bez-sieci" || version === 0) return false;
        const answer = await fetch(`${server.url}${url}`);
        const html = (await answer.text()).replace("</body>", `<!-- wydanie ${version} --></body>`);
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": answer.headers.get("content-security-policy")! }).end(html);
        return true;
      };
      const versions = () => page.evaluate(async () => {
        const texts: string[] = [];
        for (const name of (await caches.keys()).filter((entry) => entry.startsWith("life-os-bez-sieci-")).sort()) {
          // Not `open`: it would make a cache the worker has just removed.
          const saved = await caches.match("/bez-sieci", { cacheName: name });
          texts.push(saved ? /wydanie \d/.exec(await saved.text())?.[0] ?? "pierwsza" : "w trakcie");
        }
        return texts;
      });
      // The device has set its clock back: the saved page seems to be from the future. The next ones are newer all the same.
      // Not in WebKit: a page copied between caches by hand is lost there when the first cache goes.
      if (browserName !== "webkit") {
        await page.evaluate(async () => {
          const prefix = "life-os-bez-sieci-";
          const names = (await caches.keys()).filter((entry) => entry.startsWith(prefix));
          const newest = await caches.open(names.sort().at(-1)!);
          const later = await caches.open(`${prefix}${Date.now() + 3_600_000}`);
          for (const request of await newest.keys()) await later.put(request, (await newest.match(request))!);
          for (const name of names) await caches.delete(name);
        });
      }
      for (version of [1, 2, 3]) {
        await page.goto(list);
        await expect(item(page, "mleko")).toBeVisible();
        await expect.poll(versions).toEqual([version === 1 ? "pierwsza" : `wydanie ${version - 1}`, `wydanie ${version}`]);
      }
      relay.cut();
      await page.goto(list);
      await expect(savedPage(page)).toBeVisible();
      relay.down = false;
      relay.answer = undefined;
    });

    await test.step("Nowy plik workera przejmuje otwartą stronę", async () => {
      relay.answer = async ({ url }, response) => {
        if (url !== "/sw.js") return false;
        const source = await (await fetch(`${server.url}/sw.js`)).text();
        response.writeHead(200, { "Content-Type": "application/javascript" })
          .end(`${source}\nself.addEventListener("message", (event) => event.source?.postMessage("nowy worker"));`);
        return true;
      };
      await page.goto(list);
      await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
        navigator.serviceWorker.onmessage = ({ data }) => resolve(data);
        void navigator.serviceWorker.ready.then(({ active }) => active!.postMessage("jesteś?"));
        setTimeout(resolve, 500, null);
      })), { timeout: 15_000 }).toBe("nowy worker");
      await expect(item(page, "mleko")).toBeVisible();
      relay.answer = undefined;
    });

    await test.step("OFFLINE_WORKER=off wyrejestrowuje worker i usuwa zapisane dane", async () => {
      await server.stop();
      server = await startExtraServer({ ...environment, OFFLINE_WORKER: "off" });
      relay.target = server.url;
      const source = await fetch(`${relay.url}/sw.js`);
      expect(await source.text()).toContain("registration.unregister()");
      expect(source.headers.get("cache-control")).toBe("no-cache");
      await page.goto(list);
      await expect(item(page, "mleko")).toBeVisible();
      await expect.poll(() => page.evaluate(async () => ({
        workers: (await navigator.serviceWorker.getRegistrations()).length, caches: await caches.keys(),
      }))).toEqual({ workers: 0, caches: [] });
      await page.waitForTimeout(1_000);
      expect(await page.evaluate(() => caches.keys())).toEqual([]);
      relay.cut();
      await expect(page.goto(list)).rejects.toThrow();
    });
  } finally {
    await server.stop();
    relay.close();
  }
});

test("worker nie siedzi w cache HTTP i nie zmienia nagłówków zwykłych stron", async ({ page, request }) => {
  const worker = await request.get("/sw.js");
  expect(worker.headers()["cache-control"]).toBe("no-cache");
  expect(worker.headers()["content-type"]).toContain("javascript");
  await openList(page, ["mleko"]);
  await savedForOffline(page, 1);
  // Through the worker the page still comes from the server, each time with its own nonce.
  const nonces = new Set<string>();
  for (let visit = 0; visit < 2; visit += 1) {
    const response = await page.goto("/zakupy");
    expect(response!.fromServiceWorker()).toBe(true);
    nonces.add(/'nonce-([^']+)'/.exec(response!.headers()["content-security-policy"])![1]);
  }
  expect(nonces.size).toBe(2);
});
