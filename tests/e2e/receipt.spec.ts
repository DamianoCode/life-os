import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { addButton } from "./add-button";
import { formatMonth } from "../../src/modules/budget/plan";
import { syntheticPng, withExifOrientation } from "./synthetic-image";
import { allSent } from "./shopping-list";
import { openExpenseSheet } from "./expense-sheet";

// The fake provider (receipt-provider.mjs) answers by the size of the shrunk photo, with dates
// derived from RECEIPT_MOCK_DAY (fixed for the run by playwright.config.ts):
// 3000×600 → receipt from that day, 3000×900 → from the 15th of the month before,
// 3000×1200 → provider error, 3000×1500 → receipt in euro without a date,
// 3000×1800 → receipt from that day without a seller, looking like Transport.
const todayReceipt = syntheticPng(3000, 600);
const lastMonthReceipt = syntheticPng(3000, 900);
const failingReceipt = syntheticPng(3000, 1200);
const euroReceipt = syntheticPng(3000, 1500);
const noSellerReceipt = syntheticPng(3000, 1800);

const receiptDay = process.env.RECEIPT_MOCK_DAY ?? "";
const receiptMonth = receiptDay.slice(0, 7);
const lastMonth = (() => {
  const date = new Date(`${receiptMonth}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
})();

// Receipts are photographed on a phone.
test.use({ viewport: { width: 390, height: 844 } });

async function signUpWithHousehold(page: Page) {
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
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

const budgetUrl = (householdId: string, view = "") =>
  `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${receiptMonth}${view && `&widok=${view}`}`;

async function openBudgetExpenseForm(page: Page, householdId: string, opener = "Dodaj wydatek") {
  await page.goto(budgetUrl(householdId));
  // A new expense starts from "Dodaj" in the bar; a draft is picked up again in the month's card.
  return openExpenseSheet(opener === "Dodaj wydatek" ? addButton(page, "wydatek")
    : page.getByRole("region", { name: "Podsumowanie miesiąca", includeHidden: true }).getByText(opener, { exact: true }));
}

const shoppingUrl = (householdId: string) => `/zakupy?dom=${encodeURIComponent(householdId)}`;

const settleBar = (page: Page) => page.getByRole("region", { name: "Kupione bez wydatku" });

/** On the open shopping list: adds and buys the items, then opens "Zapisz wydatek" in the bar above the list. */
async function openShoppingSheet(page: Page, items: string[], opener = "Zapisz wydatek") {
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const item of items) {
    await quickAdd.fill(item);
    await quickAdd.press("Enter");
    // In the instant when the saved row takes the place of the new one, a click may miss both.
    await expect(page.getByRole("button", { name: new RegExp(`^${item}`) })).toBeVisible();
    await allSent(page);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: new RegExp(`^${item}`) }).click();
  }
  return openExpenseSheet(settleBar(page).locator("summary").filter({ hasText: opener }));
}

async function chooseReceipt(page: Page, buffer: Buffer, name = "paragon.png", mimeType = "image/png") {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Ze zdjęcia" }).click();
  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(false);
  await fileChooser.setFiles({ name, mimeType, buffer });
}

test("paragon ze zdjęcia wypełnia formularz, a zapis idzie zwykłą drogą", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  const fileInput = form.locator('input[type="file"]');
  // The fake provider is openai-compatible, which reads photos only.
  await expect(fileInput).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
  await expect(fileInput).not.toHaveAttribute("capture");
  await expect(form.getByText("Zdjęcie paragonu do 5 MB.", { exact: false })).toBeVisible();

  await chooseReceipt(page, todayReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Sklep Testowy");
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
  await expect(form.getByLabel("Data zakupu")).toHaveValue(receiptDay);
  await expect(form.getByLabel("Źródło płatności")).toHaveValue("private");
  await expect(form.getByLabel("Kwota w PLN")).toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(form.getByText("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.")).toBeVisible();
  await expect(form.getByText("Wydatek trafi do:")).toHaveCount(0);
  // Every field is filled, so the review starts at the top of the sheet, with "Ze zdjęcia" still in view.
  await expect(form.getByRole("heading", { name: "Nowy wydatek" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Ze zdjęcia" })).toBeInViewport();
  // The warnings are read out with the save button.
  const save = form.getByRole("button", { name: "Zapisz wydatek" });
  await expect(save).toHaveAccessibleDescription(/Nie rozpoznano waluty/);
  await expect(page.locator("[aria-live=polite]")).toHaveText("Wypełniono pola z paragonu. Sprawdź je i uwagi przed zapisem.");

  // A field the person edits is no longer marked.
  await form.getByLabel("Opis wydatku").fill("Sklep Testowy, zakupy");
  await expect(form.getByLabel("Opis wydatku")).not.toHaveAccessibleDescription("z paragonu — sprawdź");

  await save.click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
  await expect(form.getByText("Nie rozpoznano waluty")).toHaveCount(0);

  await page.goto(budgetUrl(householdId, "wydatki"));
  const row = page.locator(".expense-row").filter({ hasText: "Sklep Testowy, zakupy" });
  await expect(row).toContainText("123,45");
});

test("paragon z poprzedniego miesiąca trafia do tamtego miesiąca", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);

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

test("drugi paragon nie zostawia pól z pierwszego", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);

  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await expect(form.getByText(`Wydatek trafi do: ${formatMonth(lastMonth)}`)).toBeVisible();
  await form.getByLabel("Źródło płatności").selectOption("pool");

  // The second receipt is in euro and has no readable date.
  await chooseReceipt(page, euroReceipt);
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Café Berlin");
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(form.getByLabel("Kwota w PLN")).toBeFocused();
  await expect(form.getByLabel("Data zakupu")).not.toHaveValue(`${lastMonth}-15`);
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("");
  await expect(form.getByText("Wydatek trafi do:")).toHaveCount(0);
  await expect(form.getByText("Paragon w walucie EUR — wpisz kwotę w PLN.")).toBeVisible();
  // The payment source is the person's choice and stays.
  await expect(form.getByLabel("Źródło płatności")).toHaveValue("pool");
});

test("błąd odczytu zostawia formularz do ręcznego wypełnienia", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  await chooseReceipt(page, failingReceipt);
  await expect(form.getByRole("alert")).toHaveText("Nie udało się odczytać paragonu. Wpisz dane ręcznie.");
  await expect(page.getByRole("button", { name: "Ze zdjęcia" })).toBeFocused();

  await form.getByLabel("Kwota w PLN").fill("19,99");
  await form.getByLabel("Opis wydatku").fill("Wpis ręczny");
  await form.getByLabel("Kategoria", { exact: true }).selectOption("food");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
});

test("zdjęcie zapisane bokiem (EXIF 6) idzie do odczytu obrócone", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  // A 3000×600 JPEG with orientation 6 shows as 600×3000; upright and shrunk it is 400×2000.
  const sideways = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 600;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 3000, 600);
    context.fillStyle = "#000";
    context.fillRect(0, 0, 300, 600);
    return canvas.toDataURL("image/jpeg", 0.6).split(",")[1];
  }), "base64");
  await chooseReceipt(page, withExifOrientation(sideways, 6), "IMG_0001.jpg", "image/jpeg");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Sklep Obrócony");
});

test("PDF większy niż 1 MB dochodzi do serwera, który odmawia bez zużycia limitu", async ({ page }) => {
  // Above the 1 MB Server Action limit: the receipt goes to a Route Handler with its own limit.
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n% syntetyczna faktura\n"), Buffer.alloc(3 * 1024 * 1024, 0x20), Buffer.from("\n%%EOF")]);
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  await chooseReceipt(page, pdf, "faktura.pdf", "application/pdf");
  // The fake provider is openai-compatible: the handler got the whole PDF and refused it before the limits.
  await expect(form.getByRole("alert")).toHaveText("Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu.");
});

test("z Pulpitu do paragonu: „Dodaj” prowadzi do formularza wydatku", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(`/?dom=${encodeURIComponent(householdId)}`);
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await page.locator(".shell-add, .shell-tab-add").filter({ visible: true }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Wydatek lub paragon" }).click();
  await expect(page).toHaveURL(`/budzet?dom=${encodeURIComponent(householdId)}`);
  const form = await openExpenseSheet(addButton(page, "wydatek"));
  await chooseReceipt(page, todayReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");
  await expect(form.getByRole("heading", { name: "Nowy wydatek" })).toBeFocused();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek.");
});

test("odczytany paragon przetrwa przeładowanie strony", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");

  await page.reload();
  const restored = await openBudgetExpenseForm(page, householdId, "Wróć do szkicu wydatku");
  await expect(restored.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await expect(restored.getByLabel("Kwota w PLN")).toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(restored.getByText(`Wydatek trafi do: ${formatMonth(lastMonth)}`)).toBeVisible();
  await expect(restored.getByText("Wybierz kategorię ręcznie.")).toBeVisible();
});

test("zdjęcie zmniejsza się od razu także wtedy, gdy strona jest zajęta w każdej klatce", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  // A slow phone: work in 15.6 ms of each 16.7 ms frame. The page still answers taps, but has almost no idle time, and
  // `canvas.toBlob` waited for it, often longer than this check does (CI run 52274117165).
  await page.evaluate(() => {
    const frame = (start: number) => {
      while (performance.now() < start + 15.6);
      document.documentElement.dataset.frame = String(start);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
});

test("wydatek w Zakupach nie wczytuje paragonu z Budżetu", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  const form = await openBudgetExpenseForm(page, householdId);
  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  // Same tab, so the same sessionStorage.
  await page.goto(shoppingUrl(householdId));
  const expense = await openShoppingSheet(page, ["chleb"]);
  await expect(expense.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(expense.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(expense.getByText("z paragonu — sprawdź")).toHaveCount(0);
  await expect(expense.getByText("Wydatek trafi do:")).toHaveCount(0);
  await expect(expense.getByText("Wybierz kategorię ręcznie.")).toHaveCount(0);
});

test("paragon w wydatku za zakupy zostawia Żywność i trafia do budżetu", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(shoppingUrl(householdId));
  const form = await openShoppingSheet(page, ["mleko", "jabłka"]);
  await expect(form.locator('.receipt-picker input[type="file"]')).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");

  await chooseReceipt(page, todayReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("123,45");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Sklep Testowy");
  await expect(form.getByLabel("Opis wydatku")).toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(form.getByLabel("Data zakupu")).toHaveValue(receiptDay);
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
  await expect(form.getByLabel("Kategoria", { exact: true })).not.toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(form.getByText("Nie rozpoznano waluty. Sprawdź, czy kwota jest w PLN.")).toBeVisible();
  // Description and category are prefilled, so the draft is complete: focus goes to the top of the sheet.
  await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Ze zdjęcia" })).toBeInViewport();

  // The next receipt has no seller and looks like Transport: the sheet keeps its description and category.
  await chooseReceipt(page, noSellerReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("56,78");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(form.getByLabel("Opis wydatku")).not.toHaveAccessibleDescription("z paragonu — sprawdź");
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
  await expect(form.getByText("Paragon wygląda na kategorię Transport — sprawdź.")).toBeVisible();
  await expect(form.getByText("Nie rozpoznano waluty")).toHaveCount(0);
  await expect(form.getByText("Uzupełnij opis ręcznie")).toHaveCount(0);
  const save = form.getByRole("button", { name: "Zapisz wydatek" });
  await expect(save).toHaveAccessibleDescription(/kategorię Transport/);

  await save.click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
  await expect(form.getByText("Paragon wygląda na kategorię")).toHaveCount(0);
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("");

  await page.goto(budgetUrl(householdId, "wydatki"));
  const row = page.locator(".expense-row").filter({ hasText: "Zakupy spożywcze" });
  await expect(row).toContainText("56,78");
  await expect(row).toContainText("Żywność");
});

test("paragon z Zakupów nie trafia do Budżetu, a nowa wizyta na liście zaczyna od czystego szkicu", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(shoppingUrl(householdId));
  let form = await openShoppingSheet(page, ["chleb"]);
  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Apteka Testowa");
  await expect(form.getByText(`Wydatek trafi do: ${formatMonth(lastMonth)}`)).toBeVisible();
  // The shopping draft stays live: not saved.
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  // Same tab: the budget's own draft is untouched by the shopping sheet.
  const budget = await openBudgetExpenseForm(page, householdId);
  await expect(budget.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(budget.getByLabel("Opis wydatku")).toHaveValue("");
  await expect(budget.getByLabel("Kategoria", { exact: true })).toHaveValue("");
  await expect(budget.getByText("z paragonu — sprawdź")).toHaveCount(0);
  await expect(budget.locator(".receipt-warnings")).toHaveCount(0);

  // Leaving the page ends the draft (it lives only in memory); the bought items wait for their expense.
  await page.goto(shoppingUrl(householdId));
  form = await openShoppingSheet(page, ["masło"]);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(form.locator(".receipt-warnings")).toHaveCount(0);
  await expect(form.getByRole("checkbox", { name: "chleb" })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: "masło" })).toBeChecked();
});

test("„Zamknij” zachowuje szkic, a po zapisie kolejny wydatek zaczyna od czystego", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(shoppingUrl(householdId));
  let form = await openShoppingSheet(page, ["chleb"]);
  await chooseReceipt(page, lastMonthReceipt);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  // Closing the sheet keeps the draft.
  form = await openExpenseSheet(settleBar(page).locator("summary").filter({ hasText: "Wróć do szkicu wydatku" }));
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("45,60");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Apteka Testowa");
  await expect(form.getByText(`Wydatek trafi do: ${formatMonth(lastMonth)}`)).toBeVisible();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
  await expect(form.getByText("Wszystkie kupione pozycje mają już wydatek.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await expect(settleBar(page)).toHaveCount(0);

  // The next purchase: a clean form, without the saved notice or the receipt's month.
  form = await openShoppingSheet(page, ["masło"]);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(form.getByText("z paragonu — sprawdź")).toHaveCount(0);
  await expect(form.getByText("Wydatek trafi do:")).toHaveCount(0);
  await expect(form.locator('input[name="month"]')).toHaveValue(receiptMonth);
  await expect(form.getByRole("status")).toHaveCount(0);
  await expect(form.getByRole("checkbox")).toHaveCount(1);

  await page.goto(budgetUrl(householdId, "wydatki").replace(receiptMonth, lastMonth));
  await expect(page.locator(".expense-row").filter({ hasText: "Apteka Testowa" })).toContainText("45,60");
});

test("odpowiedź odczytu po zniknięciu arkusza niczego nie wypełnia ani nie przekierowuje", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(shoppingUrl(householdId));
  // Holds each read until the test lets it through: with the provider's answer or an expired session.
  type Answer = "provider" | "expired";
  const held: ((answer: Answer) => Promise<void>)[] = [];
  let arrived = () => {};
  await page.route("**/budzet/paragon", (route) => new Promise<void>((done) => {
    held.push(async (answer) => {
      const reply = answer === "provider"
        ? route.continue()
        : route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Sesja wygasła." }) });
      // The browser may have given up on the request already.
      await reply.catch(() => {});
      done();
    });
    arrived();
  }));

  for (const [item, answer] of [["chleb", "provider"], ["masło", "expired"]] as const) {
    const form = await openShoppingSheet(page, [item]);
    const waiting = new Promise<void>((resolve) => { arrived = resolve; });
    await chooseReceipt(page, lastMonthReceipt);
    await waiting;
    await form.getByRole("button", { name: "Zamknij", exact: true }).click();
    // Un-ticked, the only bought item is to buy again: the bar goes (only "Mam paragon" stays), and the sheet with its draft.
    await page.getByRole("heading", { name: "Kupione (1)" }).click();
    await page.getByRole("button", { name: new RegExp(`^${item}`) }).click();
    await expect(settleBar(page)).toHaveCount(0);
    await held.shift()!(answer);
    // Time for a late answer to land, if anything still listened for it.
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/zakupy\?/);
  }

  const form = await openShoppingSheet(page, ["ser"]);
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("");
  await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
  await expect(form.getByText("z paragonu — sprawdź")).toHaveCount(0);
});

test("wygasła sesja podczas odczytu prowadzi do logowania", async ({ page, context }) => {
  const householdId = await signUpWithHousehold(page);
  await openBudgetExpenseForm(page, householdId);
  await context.clearCookies();
  await chooseReceipt(page, todayReceipt);
  await expect(page).toHaveURL(/\/logowanie/);
});

test("odczyt przez HTTP wymaga tej samej strony i sesji", async ({ request, baseURL }) => {
  const multipart = { householdId: "dom", file: { name: "paragon.png", mimeType: "image/png", buffer: todayReceipt } };
  const foreign = await request.post("/budzet/paragon", { multipart, headers: { origin: "https://zly.example" } });
  expect(foreign.status()).toBe(403);
  const anonymous = await request.post("/budzet/paragon", { multipart, headers: { origin: baseURL ?? "" } });
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()["cache-control"]).toBe("no-store");
  expect(await anonymous.json()).toEqual({ ok: false, error: "Sesja wygasła. Zaloguj się ponownie." });
});
