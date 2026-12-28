import "dotenv/config";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { requiredEnv } from "../../src/lib/env";
import { databaseRelay, startExtraServer } from "./extra-server";
import { signUpWithHousehold } from "./signup";

test.use({ viewport: { width: 390, height: 844 } });

test("nieznany adres i brakujący przepis: 404 po polsku z powrotem do Pulpitu, także bez JavaScriptu", async ({ page, browser }) => {
  const unknown = await page.goto("/nie-ma-mnie");
  expect(unknown?.status()).toBe(404);
  await expect(page).toHaveTitle("Nie ma takiej strony · Life OS");
  await expect(page.getByRole("heading", { name: "Nie ma takiej strony" })).toBeVisible();
  await expect(page.getByText("could not be found")).toHaveCount(0);

  await signUpWithHousehold(page);
  const recipe = await page.goto(`/przepisy/${randomUUID()}`);
  expect(recipe?.status()).toBe(404);
  await page.getByRole("link", { name: "Wróć do Pulpitu" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  const context = await browser.newContext({ javaScriptEnabled: false });
  const plain = await context.newPage();
  await plain.goto("/nie-ma-mnie");
  await plain.getByRole("link", { name: "Wróć do Pulpitu" }).click();
  await expect(plain).toHaveURL(/\/logowanie$/);
  await context.close();
});

test("baza niedostępna: strona błędu bez szczegółów, „Spróbuj ponownie” wczytuje ekran po powrocie bazy", async ({ page }) => {
  await signUpWithHousehold(page);
  const relay = await databaseRelay(requiredEnv("APP_DATABASE_URL"));
  const server = await startExtraServer({ APP_DATABASE_URL: relay.url });
  try {
    relay.cut();
    const response = await page.goto(`${server.url}/zadania`);
    expect(response?.status()).toBe(500);
    const alert = page.getByRole("alert").filter({ hasText: "Coś poszło nie tak" });
    await expect(alert).toBeVisible();
    await expect(page.getByText(/^Kod błędu: \S+$/)).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/select|ECONN|Failed query|Error:/i);
    await expect(page.getByRole("link", { name: "Wróć do Pulpitu" })).toHaveAttribute("href", "/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // Still down: the same screen again, not a blank one.
    const retry = page.getByRole("link", { name: "Spróbuj ponownie" });
    await retry.click();
    await expect(alert).toBeVisible();

    relay.restore();
    await retry.click();
    await expect(page.getByRole("heading", { name: "Zadania", exact: true })).toBeVisible();
    await expect(alert).toHaveCount(0);
  } finally {
    await server.stop();
    relay.close();
  }
});
