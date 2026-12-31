import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { contrastStates, weakContrast } from "./contrast";
import { signUpWithHousehold } from "./signup";
import { openList } from "./shopping-list";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { weekOf } from "../../src/modules/meal-plan/week";
import { reviewableWeeks } from "../../src/modules/week-review/week";

/** Without a week in the address "Przegląd tygodnia" asks for one on Thursdays and Fridays. */
const reviewWeek = `tydzien=${weekOf(reviewableWeeks(todayInWarsaw())[1])}`;
const night = "rgb(23, 30, 23)";
const day = "rgb(243, 244, 239)";
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
/** The `theme-color` the browser takes: the first one that applies. */
const frame = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
  .find(({ media }) => !media || matchMedia(media).matches)?.content);
const choice = (page: Page, name: string) => page.getByRole("radio", { name });

test("motyw idzie za systemem, a wybór działa od razu, zostaje na urządzeniu i jest w pierwszym HTML", async ({ page, context, browserName }) => {
  const household = await signUpWithHousehold(page);
  await page.goto("/konto");
  await expect(choice(page, "Jak w systemie")).toBeChecked();
  expect([await background(page), await frame(page)]).toEqual([day, "#1c3a30"]);

  await test.step("zmiana systemu na żywo", async () => {
    await page.emulateMedia({ colorScheme: "dark" });
    expect([await background(page), await frame(page)]).toEqual([night, "#11291f"]);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toContain("dark");
    await page.emulateMedia({ colorScheme: "light" });
    expect(await background(page)).toBe(day);
  });

  await test.step("wybór bez przeładowania", async () => {
    await page.evaluate(() => { document.body.dataset.sameDocument = "tak"; });
    await choice(page, "Ciemny").check({ force: true });
    expect(await background(page)).toBe(night);
    await expect.poll(async () => (await context.cookies()).find(({ name }) => name === "life-os-motyw")?.value).toBe("dark");
    await expect.poll(() => frame(page)).toBe("#11291f");
    await expect(page.locator("body")).toHaveAttribute("data-same-document", "tak");
    // Beyond a year (WebKit cuts it to one): the choice does not fade away between visits.
    expect((await context.cookies()).find(({ name }) => name === "life-os-motyw")!.expires).toBeGreaterThan(Date.now() / 1000 + (browserName === "webkit" ? 360 : 390) * 86_400);
  });

  await test.step("pierwszy HTML ma motyw, także na stronach bez ramy", async () => {
    for (const address of ["/konto", `/budzet?dom=${household}`, "/logowanie/odzyskaj-haslo", "/nie-ma-takiej"]) {
      const html = await (await context.request.get(address)).text();
      expect(html, address).toMatch(/<html[^>]* data-theme="dark"/);
      expect(html.match(/<meta name="theme-color"[^>]*>/g), address).toEqual(['<meta name="theme-color" content="#11291f"/>']);
    }
    await page.reload();
    expect(await background(page)).toBe(night);
    await expect(choice(page, "Ciemny")).toBeChecked();
  });

  await test.step("inna karta dostaje wybór z następnym ekranem", async () => {
    const other = await context.newPage();
    await other.goto("/konto");
    await choice(page, "Jasny").check({ force: true });
    await expect.poll(async () => (await context.cookies()).find(({ name }) => name === "life-os-motyw")?.value).toBe("light");
    await other.locator(".shell-sidebar").getByRole("link", { name: "Zadania" }).click();
    await expect.poll(() => background(other)).toBe(day);
    await other.close();
  });

  await test.step("wybór wygrywa z systemem, a „Jak w systemie” go oddaje", async () => {
    await page.emulateMedia({ colorScheme: "dark" });
    expect([await background(page), await frame(page)]).toEqual([day, "#1c3a30"]);
    await choice(page, "Jak w systemie").check({ force: true });
    expect(await background(page)).toBe(night);
    await expect.poll(async () => (await context.cookies()).some(({ name }) => name === "life-os-motyw")).toBe(false);
  });
});

test("nieudany zapis wraca do poprzedniego motywu i mówi o tym", async ({ page, context }) => {
  await signUpWithHousehold(page);
  await page.goto("/konto");
  await context.setOffline(true);
  // Not `check()`: it also expects the choice to stay, and offline the app may take it back before that look.
  await choice(page, "Ciemny").click({ force: true });
  await expect(page.getByText("Nie udało się zapisać wyboru.")).toBeVisible();
  await expect(choice(page, "Jak w systemie")).toBeChecked();
  expect(await background(page)).toBe(day);
});

test("bez JavaScriptu: system, zapisany wybór i zmiana wyboru", async ({ browser, page, baseURL }) => {
  await signUpWithHousehold(page);
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, colorScheme: "dark", storageState: await page.context().storageState() });
  const plain = await context.newPage();
  // Evaluating needs no JavaScript of the page.
  await plain.goto("/konto");
  await expect(plain.locator("body")).toHaveCSS("background-color", night);
  await choice(plain, "Jasny").check({ force: true });
  await plain.getByRole("button", { name: "Zapisz wygląd" }).click();
  await expect(plain.locator("body")).toHaveCSS("background-color", day);
  await expect(choice(plain, "Jasny")).toBeChecked();
  await plain.goto("/zadania");
  await expect(plain.locator("body")).toHaveCSS("background-color", day);
  await context.close();
});

test.describe("bez sieci", () => {
  test.use({ serviceWorkers: "allow" });

  test("zapisana strona ma motyw wybrany na urządzeniu, od pierwszego HTML", async ({ page, context }) => {
    test.setTimeout(90_000);
    const { householdId } = await openList(page, ["mleko"]);
    const savedTheme = () => page.evaluate(async () => (await caches.match("/konto/zapisany-motyw"))?.text() ?? null);
    await expect.poll(async () => (await page.evaluate(() => caches.keys())).some((name) => name.startsWith("life-os-bez-sieci-")), { timeout: 15_000 }).toBe(true);
    // The list follows once the worker runs: leaving in between would leave it unsaved.
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/zakupy/zapisana-lista"))), { timeout: 15_000 }).toBe(true);
    await expect.poll(savedTheme).toBeNull();
    await page.goto("/konto");
    await choice(page, "Ciemny").check({ force: true });
    await expect.poll(savedTheme).toBe("dark");
    // Same as the server's page: the policy still holds and nothing is taken back once the page runs.
    const violations: string[] = [];
    page.on("console", (message) => { if (/Content Security Policy/.test(message.text())) violations.push(message.text()); });

    await context.setOffline(true);
    const answer = await page.goto("/budzet");
    expect(answer!.fromServiceWorker()).toBe(true);
    expect(await answer!.text()).toMatch(/<html[^>]* data-theme="dark"/);
    await expect(page.locator(".offline-screen[data-ready]")).toBeVisible();
    expect([await background(page), await frame(page)]).toEqual([night, "#11291f"]);
    await page.goto(`/zakupy?dom=${householdId}`);
    await expect(page.locator(".offline-list")).toBeVisible();
    expect(await background(page)).toBe(night);
    expect(violations).toEqual([]);

    await context.setOffline(false);
    // The saved page goes back to the server's by itself; a second navigation would cut it off.
    await expect(page.locator(".shell-sidebar")).toHaveCount(1, { timeout: 40_000 });
    await page.goto("/konto");
    // Leaving before the server has the choice as well would bring the old one back.
    const stored = page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/konto"));
    await choice(page, "Jak w systemie").check({ force: true });
    await (await stored).finished();
    await expect.poll(savedTheme).toBeNull();
    await context.setOffline(true);
    // WebKit's worker sees what the page removed only a moment later.
    await expect(async () => {
      await page.goto("/budzet");
      await expect(page.locator(".offline-screen[data-ready]")).toBeVisible();
      expect(await background(page)).toBe(day);
    }).toPass({ timeout: 10_000 });
    await page.emulateMedia({ colorScheme: "dark" });
    expect([await background(page), await frame(page)]).toEqual([night, "#11291f"]);
  });
});

test("górny pasek z „Dodaj” i „Szukaj” mieści się w jednej linii przy 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const household = await signUpWithHousehold(page);
  await page.goto(`/przeglad?dom=${household}&${reviewWeek}&krok=tydzien`);
  const bar = page.locator(".shell-topbar");
  await expect(bar.getByRole("link", { name: "Dodaj" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Szukaj" })).toBeVisible();
  expect(await bar.locator(".shell-brand > span").evaluate((name) => name.getClientRects().length)).toBe(1);
  expect((await bar.locator(".shell-brand > span").boundingBox())!.height).toBeLessThan(35);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`kontrast, motyw ${colorScheme === "dark" ? "ciemny" : "jasny"}`, () => {
    test.use({ colorScheme, contextOptions: { reducedMotion: "reduce" } });

    test("teksty, ikony, pola i stany na prawdziwych ekranach", async ({ page }) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width: 390, height: 844 });
      const household = await signUpWithHousehold(page);
      const dom = `dom=${household}`;
      const today = todayInWarsaw();
      for (const text of ["mleko 2 l", "chleb"]) {
        await page.goto(`/zakupy?${dom}`);
        await page.locator(".shopping-quick-add-row input").first().fill(text);
        await page.locator(".shopping-quick-add button").first().click();
        await expect(page.getByRole("button", { name: new RegExp(`^${text.split(" ")[0]}`) }).first()).toBeVisible();
      }
      await page.goto(`/zadania?${dom}`);
      await page.getByRole("button", { name: "Dodaj zadanie" }).or(page.locator("summary", { hasText: "Dodaj zadanie" })).first().click();
      await page.getByLabel("Zadanie", { exact: true }).or(page.locator("input[name=title]")).locator("visible=true").first().fill(`Umyć okna ${randomUUID().slice(0, 4)}`);
      await page.locator("form button.primary").locator("visible=true").first().click();
      await expect(page.locator(".task-row-title", { hasText: "Umyć okna" }).first()).toBeVisible();

      /** What to open before measuring; the rest is as the address shows it. */
      const screens: [string, string?][] = [
        [`/?${dom}`], [`/?${dom}`, ".pulpit-config-button"], [`/?${dom}`, ".shell-menu > summary"],
        [`/zadania?${dom}`, ".task-row summary"], [`/kalendarz?${dom}&widok=miesiac`, ".cal-filters > summary"],
        [`/kalendarz?${dom}&widok=agenda`], [`/kalendarz?${dom}&widok=miesiac&panel=${today}&wydarzenie=nowe`],
        [`/budzet?${dom}`], [`/budzet?${dom}`, ".budget-tabbar-add"], [`/budzet?${dom}&widok=oplaty`, ".bill-sheet > summary"],
        [`/budzet?${dom}&widok=cele`], [`/budzet?${dom}&widok=plan`], [`/zakupy?${dom}`, ".shopping-row-edit"], [`/zakupy/ceny?${dom}`],
        [`/zapasy?${dom}`], [`/zapasy/przeglad?${dom}`], [`/przepisy?${dom}`], [`/przepisy/nowy?${dom}`], [`/jadlospis?${dom}`, ".plan-day-add"],
        [`/przeglad?${dom}&${reviewWeek}&krok=tydzien`], [`/przeglad?${dom}&${reviewWeek}&krok=zakupy`], [`/dodaj?${dom}`], [`/szukaj?${dom}&q=mle`],
        [`/konto?${dom}`], [`/gospodarstwo?${dom}`], ["/nie-ma-takiej"], ["/bez-sieci"], ["/logowanie/odzyskaj-haslo"],
      ];
      const weak: string[] = [];
      for (const [address, open] of screens) {
        await page.goto(address);
        if (open) {
          // Openers work once the page runs; the menu and filters also before.
          await page.waitForLoadState("networkidle");
          await page.locator(open).locator("visible=true").first().click();
        }
        await page.keyboard.press("Tab");
        for (const state of contrastStates) weak.push(...(await weakContrast(page, state)).map((line) => `${address} [${state}] ${line}`));
      }
      expect(weak).toEqual([]);
    });
  });
}
