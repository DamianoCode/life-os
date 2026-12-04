import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("rejestracja, prywatne i wspólne zadania, trwałość oraz widok mobilny", async ({ page }) => {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/");
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Zadania" })).toBeVisible();

  await page.getByLabel("Nazwa zadania").fill("Odebrać paczkę");
  await page.getByLabel("Zaplanowany dzień").fill("2026-12-03");
  await page.getByRole("button", { name: "Dodaj zadanie" }).click();
  await expect(page.getByRole("region", { name: "Prywatne" }).getByText("Odebrać paczkę")).toBeVisible();

  await page.getByText("Nowe gospodarstwo", { exact: true }).click();
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page.getByRole("region", { name: "Wspólne" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Nazwa zadania").fill("Zapłacić rachunek");
  await page.getByLabel("Widoczność").selectOption("household");
  await page.getByRole("button", { name: "Dodaj zadanie" }).click();
  await expect(page.getByRole("region", { name: "Wspólne" }).getByText("Zapłacić rachunek")).toBeVisible();

  await page.getByRole("button", { name: "Ukończ zadanie Zapłacić rachunek" }).click();
  await expect(page.getByRole("button", { name: "Przywróć zadanie Zapłacić rachunek" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Przywróć zadanie Zapłacić rachunek" }).click();
  await expect(page.getByRole("button", { name: "Ukończ zadanie Zapłacić rachunek" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.getByLabel("Menu", { exact: true }).click();
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByText("Odebrać paczkę", { exact: true })).toBeVisible();
  await expect(page.getByText("Zapłacić rachunek", { exact: true })).toBeVisible();
});
