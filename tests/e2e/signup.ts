import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/** The sign-up form from an invitation link shows the invited address read-only; elsewhere it is typed in. */
export async function fillSignupEmail(page: Page, email: string) {
  const field = page.getByLabel("Adres e-mail");
  if (await field.isEditable()) await field.fill(email);
  else await expect(field).toHaveValue(email);
}

/** The invitation page an invitation e-mail leads to after sign-in (the mail links to the login page with the secret). */
export function invitationPage(mailUrl: string) {
  const url = new URL(mailUrl);
  return new URL(`/zaproszenie/${url.searchParams.get("zaproszenie")}`, url).href;
}

/** A new account with a household, on its Pulpit; returns the household's id. */
export async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom")!;
}
