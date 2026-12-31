import { expect, type Page } from "@playwright/test";

/** Turns a card of the Pulpit on, the way a person does it: "Dostosuj", the card, "Gotowe". */
export async function showCard(page: Page, label: string) {
  await page.getByRole("link", { name: "Dostosuj", exact: true }).click();
  await page.getByRole("region", { name: "Dodaj kartę" }).getByRole("button", { name: label, exact: true }).click();
  await saveLayout(page);
}

export async function saveLayout(page: Page) {
  await page.getByRole("button", { name: "Gotowe", exact: true }).click();
  await expect(page.getByRole("region", { name: "Układ Pulpitu" })).toHaveCount(0);
}
