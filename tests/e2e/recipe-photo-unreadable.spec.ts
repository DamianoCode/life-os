import { expect, test } from "./test";
import { signUpWithHousehold } from "./signup";
import { syntheticPng } from "./synthetic-image";
import { watchViolations } from "./violations";

// Chromium keeps no body of an image it cannot read, so Playwright's trace asks for the `blob:` once more by itself
// (Network.loadNetworkResource), and the policy counts that as a connection of the page. Without the trace every violation
// here is the app's own. In a file of its own, because the trace can be switched off only for a whole one.
test.use({ trace: "off" });

test("plik, który nie jest zdjęciem: mówi o tym, a ponowiony zapis dobrego zdjęcia nie pokazuje już tego błędu", async ({ page }) => {
  const violations = await watchViolations(page);
  const household = await signUpWithHousehold(page);
  await page.goto(`/przepisy/nowy?dom=${household}`);
  await page.getByLabel("Nazwa przepisu").fill("Kopytka");
  await page.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page.getByRole("heading", { name: "Kopytka", level: 1 })).toBeVisible();

  const place = page.getByRole("group", { name: "Zdjęcie przepisu" });
  const alert = place.getByRole("alert");
  await expect(place.getByRole("button", { name: "Dodaj zdjęcie" })).toBeEnabled();
  const input = page.locator("[data-photo-input]");
  const notPhoto = { name: "notatka.jpg", mimeType: "image/jpeg", buffer: Buffer.from("to nie jest zdjęcie") };
  await input.setInputFiles(notPhoto);
  await expect(alert).toContainText("Nie udało się otworzyć tego pliku");

  // One save, not one request: the page also reads its links ahead under these addresses.
  let broken = false;
  await page.route("**/przepisy/**", (route) => {
    if (broken || route.request().method() !== "POST") return route.fallback();
    broken = true;
    return route.abort();
  });
  await input.setInputFiles({ name: "danie.png", mimeType: "image/png", buffer: syntheticPng(1600, 1200) });
  await expect(alert).toContainText("Nie udało się zapisać zdjęcia.");
  await input.setInputFiles(notPhoto);
  await expect(alert).toContainText("Nie udało się otworzyć tego pliku");
  await place.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(place.getByRole("img", { name: /^Zdjęcie dania/ })).toBeVisible();
  await expect(place.getByText("Dodano zdjęcie.")).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect(violations).toEqual([]);
});
