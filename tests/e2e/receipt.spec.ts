import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { currentMonth, formatMonth } from "../../src/modules/budget/plan";
import { syntheticPng } from "./synthetic-image";

// The fake provider (receipt-provider.mjs) answers by the height of the shrunk photo:
// 3000×600 → 2000×400 receipt from today, 3000×900 → 2000×600 receipt from last month, 3000×1200 → error.
const todayReceipt = syntheticPng(3000, 600);
const lastMonthReceipt = syntheticPng(3000, 900);
const failingReceipt = syntheticPng(3000, 1200);

// Receipts are photographed on a phone.
test.use({ viewport: { width: 390, height: 844 } });

async function openExpenseForm(page: Page) {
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
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}`);
  await page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true }).getByText("Dodaj wydatek", { exact: true }).click();
  const form = page.getByRole("form", { name: "Dodaj wydatek" });
  await expect(form).toHaveAttribute("data-ready", "true");
  return { form, householdId };
}

async function chooseReceipt(page: Page, buffer: Buffer) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Ze zdjęcia" }).click();
  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(false);
  await fileChooser.setFiles({ name: "paragon.png", mimeType: "image/png", buffer });
}

test("paragon ze zdjęcia wypełnia formularz, a zapis idzie zwykłą drogą", async ({ page }) => {
  const { form, householdId } = await openExpenseForm(page);
  await expect(form.locator('input[type="file"]')).toHaveAttribute("accept", "image/jpeg,image/png,image/webp,application/pdf");
  await expect(form.locator('input[type="file"]')).not.toHaveAttribute("capture");

  await chooseReceipt(page, todayReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Sklep Testowy");
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
  await expect(form.getByLabel("Źródło płatności")).toHaveValue("private");
  await expect(form.getByLabel("Kwota w PLN")).toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(form.getByText("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.")).toBeVisible();
  await expect(form.getByText("Wydatek trafi do:")).toHaveCount(0);
  // Every field is filled, so the person goes straight to saving.
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeFocused();

  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
  await expect(form.getByText("Nie rozpoznano waluty")).toHaveCount(0);

  await page.goto(`/budzet?dom=${encodeURIComponent(householdId)}&widok=wydatki`);
  const row = page.locator(".expense-row").filter({ hasText: "Sklep Testowy" });
  await expect(row).toContainText("123,45");
});

test("paragon z poprzedniego miesiąca trafia do tamtego miesiąca", async ({ page }) => {
  const now = new Date(`${currentMonth()}-01T00:00:00Z`);
  now.setUTCMonth(now.getUTCMonth() - 1);
  const lastMonth = now.toISOString().slice(0, 7);
  const { form } = await openExpenseForm(page);

  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Data zakupu")).toHaveValue(`${lastMonth}-15`);
  await expect(form.getByText(`Wydatek trafi do: ${formatMonth(lastMonth)}`)).toBeVisible();
  await expect(form.getByText("Wybierz kategorię ręcznie.")).toBeVisible();
  // The category is the first field the receipt left empty.
  const category = form.getByLabel("Kategoria", { exact: true });
  await expect(category).toBeFocused();
  await category.selectOption("other");

  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
  await form.getByRole("link", { name: `Pokaż ${formatMonth(lastMonth)}` }).click();
  await expect(page).toHaveURL(new RegExp(`miesiac=${lastMonth}`));
  const row = page.locator(".expense-row").filter({ hasText: "Apteka Testowa" });
  await expect(row).toContainText("45,60");
  await expect(row).toContainText("Pozostałe");
});

test("błąd odczytu zostawia formularz do ręcznego wypełnienia", async ({ page }) => {
  const { form } = await openExpenseForm(page);
  await chooseReceipt(page, failingReceipt);
  await expect(form.getByRole("alert")).toHaveText("Nie udało się odczytać paragonu. Wpisz dane ręcznie.");
  await expect(page.getByRole("button", { name: "Ze zdjęcia" })).toBeFocused();

  await form.getByLabel("Kwota w PLN").fill("19,99");
  await form.getByLabel("Opis wydatku").fill("Wpis ręczny");
  await form.getByLabel("Kategoria", { exact: true }).selectOption("food");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
});

test("PDF większy niż 1 MB dochodzi do serwera bez zmian", async ({ page }) => {
  // Above Next's default 1 MB Server Action limit, below ours (next.config.ts). Without the raised
  // limit the request fails before the action runs and the form shows the generic failure instead.
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n% syntetyczna faktura\n"), Buffer.alloc(3 * 1024 * 1024, 0x20), Buffer.from("\n%%EOF")]);
  const { form } = await openExpenseForm(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Ze zdjęcia" }).click();
  await (await chooser).setFiles({ name: "faktura.pdf", mimeType: "application/pdf", buffer: pdf });
  // The fake provider is openai-compatible, which reads only photos: the action got the whole PDF and said so.
  await expect(form.getByRole("alert")).toHaveText("Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.");
});
