import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const modules = ["Pulpit", "Kalendarz", "Zadania", "Budżet", "Jadłospis", "Zakupy", "Zapasy", "Przepisy"];
// Synthetic and long on purpose; alphabetically second, so "first household" fallbacks show up as a wrong context.
const longName = "Gospodarstwo przy ulicy Źdźbłowej w Szczebrzeszynie nad Wieprzem";

async function createHousehold(page: Page, name: string) {
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill(name);
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom")!;
}

const menuButton = (page: Page) => page.locator(".shell-menu > summary");
const menuPanel = (page: Page) => page.locator(".shell-menu-panel");
const isOpen = (page: Page) => page.locator(".shell-menu").evaluate((menu: HTMLDetailsElement) => menu.open);

test("rama: kolejność modułów, logo w tym samym domu i menu telefonu nad paskiem Budżetu", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  const sidebar = page.locator(".shell-sidebar");
  await test.step("Bez domu: logo i Pulpit prowadzą pod ten sam adres, Kuchnia to podpisana grupa", async () => {
    const nav = sidebar.getByRole("navigation", { name: "Moduły" });
    await expect(nav.getByRole("link")).toHaveText(modules);
    await expect(nav.getByRole("list", { name: "Kuchnia" }).getByRole("link")).toHaveText(["Jadłospis", "Zakupy", "Zapasy", "Przepisy"]);
    await expect(sidebar.getByRole("link", { name: "Life OS" })).toHaveAttribute("href", "/");
    await expect(nav.getByRole("link", { name: "Pulpit" })).toHaveAttribute("href", "/");
  });

  await createHousehold(page, "Dom pod lasem");
  const second = await createHousehold(page, longName);
  const budget = `/budzet?dom=${encodeURIComponent(second)}`;

  await test.step("Desktop: logo z Budżetu drugiego domu wraca na Pulpit tego domu", async () => {
    await page.goto(budget);
    const pulpitHref = await sidebar.getByRole("link", { name: "Pulpit" }).getAttribute("href");
    expect(pulpitHref).toBe(`/?dom=${encodeURIComponent(second)}`);
    await expect(sidebar.getByRole("link", { name: "Life OS" })).toHaveAttribute("href", pulpitHref!);
    await sidebar.getByRole("link", { name: "Life OS" }).click();
    await expect(page).toHaveURL(pulpitHref!);
    await expect(page.locator(".pulpit-header .page-title").getByText(/Szczebrzeszynie/)).toBeVisible();
  });

  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(budget);
  const tabbar = page.getByRole("navigation", { name: "Sekcje budżetu" });
  await expect(tabbar).toBeVisible();

  await test.step("375×667: każdy moduł i Wyloguj osiągalne nad paskiem Budżetu, także z rozwiniętym domem", async () => {
    await expect(menuButton(page)).toHaveText("Menu", { useInnerText: true });
    await menuButton(page).click();
    await expect(menuButton(page)).toHaveText("Zamknij", { useInnerText: true });
    const box = (await menuPanel(page).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(667);
    await menuPanel(page).locator(".shell-household > summary").click();
    await expect(menuPanel(page).getByRole("link", { name: "Nowe gospodarstwo" })).toBeVisible();
    for (const name of modules) {
      const link = menuPanel(page).getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", new RegExp(`dom=${second}`));
      await link.click({ trial: true });
    }
    await menuPanel(page).getByRole("button", { name: "Wyloguj" }).click({ trial: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // Nothing of the budget bar takes taps while the menu is open.
    const barBox = (await tabbar.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".budget-tabbar"), [barBox.x + barBox.width / 2, barBox.y + barBox.height / 2]);
    expect(hit).toBe(false);
  });

  await test.step("Escape zamyka menu i oddaje fokus przyciskowi; pasek Budżetu działa", async () => {
    await page.keyboard.press("Escape");
    expect(await isOpen(page)).toBe(false);
    await expect(menuButton(page)).toBeFocused();
    await expect(menuButton(page)).toHaveText("Menu", { useInnerText: true });
    await tabbar.getByRole("link").first().click({ trial: true });
  });

  await test.step("Klawiatura: Enter otwiera, Tab prowadzi po panelu, wyjście fokusem zamyka", async () => {
    await page.keyboard.press("Enter");
    expect(await isOpen(page)).toBe(true);
    await page.keyboard.press("Tab");
    await expect(menuPanel(page).locator(".shell-household > summary")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".shell-topbar .shell-brand")).toBeFocused();
    expect(await isOpen(page)).toBe(false);
  });

  await test.step("390×844: stuknięcie poza panelem zamyka menu bez działania pod spodem", async () => {
    // At 375×667 the open panel takes the whole height; the taller phone leaves page below it.
    await page.setViewportSize({ width: 390, height: 844 });
    await menuButton(page).click();
    const box = (await menuPanel(page).boundingBox())!;
    expect(box.y + box.height).toBeLessThan(800);
    await page.mouse.click(195, 830);
    expect(await isOpen(page)).toBe(false);
    await expect(page).toHaveURL(budget);
    await page.setViewportSize({ width: 375, height: 667 });
  });

  await test.step("Link do bieżącej strony też zamyka menu", async () => {
    await menuButton(page).click();
    await menuPanel(page).getByRole("link", { name: "Budżet" }).click();
    await expect.poll(() => isOpen(page)).toBe(false);
    await expect(page).toHaveURL(budget);
    await tabbar.getByRole("link").first().click({ trial: true });
  });

  await test.step("Poszerzenie okna zamyka ukryte menu", async () => {
    await menuButton(page).click();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(() => isOpen(page)).toBe(false);
    await page.setViewportSize({ width: 375, height: 667 });
  });

  await test.step("Bez JavaScriptu menu otwiera się, zamyka i prowadzi z zachowaniem domu", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 375, height: 667 } });
    const plain = await context.newPage();
    await plain.goto(budget);
    await menuButton(plain).click();
    await expect(menuButton(plain)).toHaveText("Zamknij", { useInnerText: true });
    await expect(menuPanel(plain).getByRole("link", { name: "Zapasy" })).toBeVisible();
    await expect(plain.locator(".shell-topbar .shell-brand")).toHaveAttribute("href", `/?dom=${encodeURIComponent(second)}`);
    await menuButton(plain).click();
    await expect(menuButton(plain)).toHaveText("Menu", { useInnerText: true });
    await menuButton(plain).click();
    await menuPanel(plain).getByRole("link", { name: "Zapasy" }).click();
    await expect(plain).toHaveURL(`/zapasy?dom=${encodeURIComponent(second)}`);
    await context.close();
  });
});
