import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./test";
import { startExtraServer } from "./extra-server";
import { openExpenseSheet } from "./expense-sheet";
import { signUpWithHousehold } from "./signup";
import { syntheticPng } from "./synthetic-image";

/** Everything the policy blocked, on every page and frame of the tab: from the browser's event and from its console. */
async function watchViolations(page: Page) {
  const violations: string[] = [];
  await page.exposeFunction("reportCspViolation", (text: string) => { violations.push(text); });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { reportCspViolation(text: string): void })
        .reportCspViolation(`${location.pathname}: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    if (/Content Security Policy|Permissions-Policy|Refused to/i.test(message.text())) violations.push(`${page.url()}: ${message.text()}`);
  });
  return violations;
}

const nonceOf = (policy: string | undefined) => /'nonce-([^']+)'/.exec(policy ?? "")?.[1];

test("nagłówki stron i tras: CSP z nową wartością nonce, bez X-Powered-By, trasy zachowują swoje", async ({ request }) => {
  const first = (await request.get("/logowanie")).headers();
  const second = (await request.get("/logowanie")).headers();
  expect(first["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(first["content-security-policy"]).toContain("worker-src 'self'");
  expect(first["content-security-policy"]).not.toMatch(/script-src[^;]*unsafe/);
  expect(nonceOf(first["content-security-policy"])).toBeTruthy();
  expect(nonceOf(first["content-security-policy"])).not.toBe(nonceOf(second["content-security-policy"]));
  // Plain HTTP here.
  expect(first).not.toHaveProperty("strict-transport-security");

  const missing = await request.get("/nie-ma-mnie");
  expect(await missing.text()).toContain(`nonce="${nonceOf(missing.headers()["content-security-policy"])}"`);

  for (const path of ["/logowanie", "/nie-ma-mnie", "/manifest.webmanifest", "/zdrowie/proces", "/fonts/schibsted-grotesk-latin.woff2"]) {
    const headers = (await request.get(path)).headers();
    expect(headers, path).toMatchObject({
      "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY",
      "permissions-policy": expect.stringContaining("geolocation=()"),
    });
    expect(headers, path).not.toHaveProperty("x-powered-by");
  }
  const feed = (await request.get(`/kalendarz/ics/${"a".repeat(43)}.ics`)).headers();
  expect(feed).toMatchObject({ "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" });
  const share = await request.get("/przepisy/udostepnij?text=https://example.test/zupa", { maxRedirects: 0 });
  expect(share.status()).toBe(303);
  expect(share.headers()).toMatchObject({ "referrer-policy": "no-referrer", "cache-control": "no-store" });
});

test("optymalizator obrazów Next.js jest wyłączony, a ikony i manifest działają", async ({ request }) => {
  // The address the optimizer would answer with a smaller icon.
  expect((await request.get(`/_next/image?url=${encodeURIComponent("/ikony/192.png")}&w=64&q=75`)).status()).toBe(404);
  for (const path of ["/ikony/192.png", "/ikony/maskable-512.png", "/icon", "/apple-icon"]) {
    const icon = await request.get(path);
    expect(icon.status(), path).toBe(200);
    expect(icon.headers()["content-type"], path).toBe("image/png");
    expect((await icon.body()).subarray(1, 4).toString(), path).toBe("PNG");
  }
  expect((await (await request.get("/manifest.webmanifest")).json()).icons).toHaveLength(3);
});

test("HEAD odpowiada jak GET bez treści, a za duże nagłówki dostają 431", async ({ request }) => {
  for (const path of ["/zdrowie", "/zdrowie/proces", `/kalendarz/ics/${"a".repeat(43)}.ics`]) {
    const [head, get] = [await request.head(path), await request.get(path)];
    expect(head.status(), path).toBe(get.status());
    expect((await head.body()).length, path).toBe(0);
    for (const name of ["content-type", "cache-control"]) expect(head.headers()[name], `${path} ${name}`).toBe(get.headers()[name]);
  }
  // Node's own limit for all headers together: 16 KB. Next.js does not raise it.
  expect((await request.get("/zdrowie/proces", { headers: { "X-Test": "a".repeat(12_000) } })).status()).toBe(200);
  expect((await request.get("/zdrowie/proces", { headers: { "X-Test": "a".repeat(17_000) } })).status()).toBe(431);
  expect((await request.get("/zdrowie/proces")).status()).toBe(200);
});

test("HSTS i podnoszenie do HTTPS tylko, gdy publiczny adres jest https://", async ({ request }) => {
  const server = await startExtraServer({ BETTER_AUTH_URL: "https://life.example.test" });
  try {
    const headers = (await request.get(`${server.url}/logowanie`)).headers();
    expect(headers["strict-transport-security"]).toBe("max-age=31536000");
    expect(headers["content-security-policy"]).toContain("upgrade-insecure-requests");
  } finally {
    await server.stop();
  }
});

test("główne ekrany bez naruszeń CSP, wstrzyknięty skrypt zablokowany", async ({ page }) => {
  // Over twenty full page loads, each until the network is quiet.
  test.setTimeout(90_000);
  const violations = await watchViolations(page);
  const household = await signUpWithHousehold(page);
  const dom = `dom=${encodeURIComponent(household)}`;

  await test.step("Każdy ekran wczytany od nowa", async () => {
    for (const path of ["/", "/kalendarz", "/kalendarz?widok=tydzien", "/kalendarz/subskrypcja", "/zadania", "/budzet", "/budzet?widok=wydatki",
      "/budzet?widok=cele", "/budzet?widok=plan", "/jadlospis", "/jadlospis/import", "/zakupy", "/zapasy", "/zapasy/przeglad", "/przeglad",
      "/przepisy", "/przepisy?widok=z-zapasow", "/przepisy/nowy", "/przepisy/import", "/gospodarstwo", "/konto", "/nie-ma-mnie"]) {
      await page.goto(`${path}${path.includes("?") ? "&" : "?"}${dom}`);
      await expect(page.locator("h1").first()).toBeVisible();
      // Fonts, icons and late chunks are in as well.
      await page.waitForLoadState("networkidle");
    }
  });

  await test.step("Przejścia między modułami bez przeładowania", async () => {
    await page.goto(`/?${dom}`);
    const nav = page.locator(".shell-sidebar").getByRole("navigation", { name: "Moduły" });
    for (const name of ["Kalendarz", "Zadania", "Budżet", "Jadłospis", "Zakupy", "Zapasy", "Przepisy"]) {
      await nav.getByRole("link", { name, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    }
  });
  expect(violations).toEqual([]);

  // The other way round: the check above does notice a block.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.body.append(script);
  });
  await expect.poll(() => violations.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
});

test("zdjęcie paragonu i eksport danych (blob:), import PDF (worker) i manifest działają pod CSP", async ({ page, browserName }) => {
  // Receipts are photographed on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  const violations = await watchViolations(page);
  const household = await signUpWithHousehold(page);
  const dom = `dom=${encodeURIComponent(household)}`;

  await page.goto(`/budzet?${dom}`);
  const form = await openExpenseSheet(page.getByRole("button", { name: "Dodaj wydatek" }));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Ze zdjęcia" }).click();
  await (await chooser).setFiles({ name: "paragon.png", mimeType: "image/png", buffer: syntheticPng(3000, 600) });
  // The fake provider knows this receipt by its size after shrinking, which goes through the blob: preview.
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");

  await page.goto(`/przepisy/import?${dom}`);
  const worker = page.waitForEvent("worker");
  await page.locator('input[type="file"]').setInputFiles({
    name: "ksiazka.pdf", mimeType: "application/pdf", buffer: await readFile("tests/fixtures/cookbook-sample.pdf"),
  });
  await page.getByRole("button", { name: "Wczytaj plik" }).click();
  expect(new URL((await worker).url()).origin).toBe(new URL(page.url()).origin);
  // The worker has read the book's text.
  await expect(page.getByRole("button", { name: "Odczytaj przepisy" })).toBeVisible();

  await page.goto("/konto");
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Pobierz moje dane" }).click(),
  ]);
  expect(download.url()).toMatch(/^blob:/);
  expect(await download.failure()).toBeNull();
  await expect(page.getByText("Plik jest gotowy.")).toBeVisible();

  expect(violations).toEqual([]);
  // Only Chromium tells what it read from the manifest.
  if (browserName !== "chromium") return;
  const manifest = await page.context().newCDPSession(page).then((session) => session.send("Page.getAppManifest"));
  expect(manifest.errors).toEqual([]);
  expect(JSON.parse(manifest.data ?? "{}")).toHaveProperty("share_target.action", "/przepisy/udostepnij");
});
