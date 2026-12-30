import { expect, test, type Page } from "./test";
import { signUpWithHousehold } from "./signup";
import { syntheticPng } from "./synthetic-image";

/** A recipe open in `page`, then edited in another tab: "sól" goes, "pieprz" comes and there are more potatoes. */
async function editedElsewhere(page: Page) {
  const household = await signUpWithHousehold(page);
  await page.goto(`/przepisy/nowy?dom=${household}`);
  await page.getByLabel("Nazwa przepisu").fill("Placki");
  await page.getByLabel(/^Lista składników/).fill("1 kg ziemniaki\n2 szt. cebula\nsól");
  await page.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: "Placki", level: 1 })).toBeVisible();
  // From the server, as the page of somebody who has just opened the recipe.
  await page.goto(new URL(page.url()).pathname);

  const other = await page.context().newPage();
  await other.goto(`${new URL(page.url()).pathname}/edytuj`);
  await other.locator('[data-field="quantity"]').first().fill("3");
  await other.locator('[data-field="name"]').nth(2).fill("pieprz");
  await other.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(other.locator(".recipe-ingredient-list")).toContainText("pieprz");
  await other.close();
  return household;
}

test("przepis zmieniony przez kogoś innego: lista mówi o tym, pokazuje nowe składniki, a druga próba dodaje", async ({ page }) => {
  const household = await editedElsewhere(page);
  await page.locator("summary", { hasText: "Dodaj do listy zakupów" }).click();
  const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
  await sheet.getByRole("checkbox", { name: "Kup: cebula" }).uncheck();
  await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Ktoś zmienił ten przepis. Nic nie dodano.");

  await expect(sheet.getByRole("checkbox", { name: "Kup: pieprz" })).toBeChecked();
  await expect(sheet.getByRole("checkbox", { name: "Kup: sól" })).toHaveCount(0);
  await expect(sheet.getByText("3 kg")).toBeVisible();
  // What was chosen before stays chosen.
  await expect(sheet.getByRole("checkbox", { name: "Kup: cebula" })).not.toBeChecked();
  await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
  await expect(sheet.getByText("Dodano 2 pozycje z przepisu „Placki”.")).toBeVisible();
  await page.goto(`/zakupy?dom=${household}`);
  await expect(page.locator(".shopping-row")).toHaveCount(2);
  await expect(page.locator(".shopping-row", { hasText: "pieprz" })).toBeVisible();
});

test("zdjęcie dodane do przepisu zmienionego w międzyczasie nie wywraca strony", async ({ page }) => {
  await editedElsewhere(page);
  await expect(page.getByRole("button", { name: "Dodaj zdjęcie" })).toBeEnabled();
  await page.locator("[data-photo-input]").setInputFiles({ name: "placki.png", mimeType: "image/png", buffer: syntheticPng(1600, 1200) });
  await expect(page.getByText("Dodano zdjęcie.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Placki", level: 1 })).toBeVisible();
  await expect(page.locator(".recipe-ingredient-list")).toContainText("pieprz");
});
