import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("nowe konto tworzy gospodarstwo z ramy, a właściciel otwiera jego ustawienia", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  const sidebar = page.locator(".shell-sidebar");
  await sidebar.getByRole("link", { name: /Utwórz gospodarstwo/ }).click();
  await expect(page).toHaveURL(/\/gospodarstwo$/);
  await expect(page.getByRole("heading", { name: "Twoje gospodarstwo" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Domownicy" })).toHaveCount(0);
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom pod lasem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();

  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom");
  await expect(page.locator(".pulpit-header .page-title").getByText(/· Dom pod lasem/)).toBeVisible();
  await expect(sidebar.getByRole("link", { name: /Utwórz gospodarstwo/ })).toHaveCount(0);

  await sidebar.locator(".shell-household > summary").click();
  await sidebar.getByRole("link", { name: "Ustawienia gospodarstwa" }).click();
  await expect(page).toHaveURL(`/gospodarstwo?dom=${householdId}`);
  await expect(page.getByRole("heading", { name: "Dom pod lasem", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Domownicy" }).getByText(/Iga testowa · Ty · właściciel/)).toBeVisible();
  await expect(page.getByLabel("Adres e-mail domownika")).toBeVisible();

  await page.goto("/gospodarstwo?dom=cudze-gospodarstwo");
  await expect(page.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();

  // Phone: the same entries live in "Więcej" in the bottom bar, and nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/gospodarstwo?dom=${householdId}`);
  await page.locator(".shell-menu > summary").click();
  const menu = page.locator(".shell-menu-panel");
  await menu.locator(".shell-household > summary").click();
  await expect(menu.getByRole("link", { name: "Nowe gospodarstwo" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
