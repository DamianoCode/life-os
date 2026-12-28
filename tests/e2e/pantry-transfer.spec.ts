import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { allSent } from "./shopping-list";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function noHorizontalScroll(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/** The pantry counts days in Warsaw, so the test does too. */
function warsawDay(offset: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const place = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const transferSheet = (page: Page) => page.getByRole("form", { name: "Przenieś do zapasów" });

async function addToList(page: Page, text: string) {
  const field = page.getByLabel("Dodaj do listy", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await allSent(page);
}

test("zakupy → zapasy: przeniesienie kupionych, termin, pulpit, zużycie i powrót na listę", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.goto("/logowanie");
  await signup(page, "Ola testowa", `pantry-transfer-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom po zakupach");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const listUrl = `/zakupy?dom=${householdId}`;
  const pantryUrl = `/zapasy?dom=${householdId}`;

  await test.step("Odhaczone pozycje nie trafiają do zapasów same", async () => {
    await page.goto(listUrl);
    await addToList(page, "mleko 2 l");
    await addToList(page, "chleb");
    await page.getByRole("button", { name: "mleko, 2 l", exact: true }).click();
    await page.getByRole("button", { name: "chleb", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Kupione (2)" })).toBeVisible();
    await allSent(page);
    await page.goto(pantryUrl);
    await expect(page.getByRole("heading", { name: "Zapasy są puste" })).toBeVisible();
  });

  await test.step("Przenieś do zapasów: poprawiona ilość, termin dla mleka, chleb bez zmian", async () => {
    await page.goto(listUrl);
    await page.getByRole("heading", { name: "Kupione (2)" }).click();
    await expect(page.getByText("Wyczyść kupione", { exact: true })).toBeVisible();
    await page.getByText("Przenieś do zapasów", { exact: true }).click();
    const sheet = transferSheet(page);
    await expect(sheet.getByRole("list", { name: "Kupione do przeniesienia" }).getByRole("listitem")).toHaveCount(2);
    await expect(sheet.getByRole("checkbox", { name: "Przenieś: mleko" })).toBeChecked();
    await expect(sheet.getByRole("checkbox", { name: "Przenieś: chleb" })).toBeChecked();
    // Prefilled from the list: the item's own quantity, or 1 when it had none; the place guessed from the name.
    await expect(sheet.getByLabel("Ilość: mleko")).toHaveValue("2");
    await expect(sheet.getByLabel("Jednostka: mleko")).toHaveValue("l");
    await expect(sheet.getByLabel("Miejsce: mleko")).toHaveValue("lodowka");
    await expect(sheet.getByLabel("Ilość: chleb")).toHaveValue("1");
    await expect(sheet.getByLabel("Jednostka: chleb")).toHaveValue("");
    await expect(sheet.getByLabel("Miejsce: chleb")).toHaveValue("szafka");

    // Unticking leaves an item out; ticking it again brings it back.
    await sheet.getByRole("checkbox", { name: "Przenieś: chleb" }).uncheck();
    await expect(sheet.getByRole("button", { name: "Przenieś 1 pozycję" })).toBeVisible();
    await sheet.getByRole("checkbox", { name: "Przenieś: chleb" }).check();

    await sheet.getByLabel("Ilość: mleko").fill("2");
    await sheet.getByLabel("Termin: mleko").fill(warsawDay(2));

    await page.setViewportSize({ width: 360, height: 780 });
    await noHorizontalScroll(page, 360);
    await page.setViewportSize({ width: 1280, height: 900 });

    await sheet.getByRole("button", { name: "Przenieś 2 pozycje" }).click();
    const notice = page.getByRole("status").filter({ hasText: "Przeniesiono 2 pozycje do zapasów." });
    await expect(notice).toBeVisible();
    await expect(notice.getByRole("link", { name: "Zobacz zapasy" })).toHaveAttribute("href", pantryUrl);
    await expect(sheet).toBeHidden();
  });

  await test.step("Przeniesione pozycje mają znacznik i nie są proponowane ponownie", async () => {
    await expect(page.getByRole("button", { name: "mleko, 2 l, w zapasach", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "chleb, w zapasach", exact: true })).toBeVisible();
    await expect(page.getByText("Przenieś do zapasów", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Wyczyść kupione", { exact: true })).toBeVisible();
  });

  await test.step("Zapasy: mleko w lodówce z terminem za 2 dni, chleb w szafce", async () => {
    await page.getByRole("link", { name: "Zobacz zapasy" }).click();
    await expect(page).toHaveURL(pantryUrl);
    await expect(place(page, "Lodówka").getByRole("button", { name: "mleko, 2 l", exact: true })).toBeVisible();
    await expect(place(page, "Szafka").getByRole("button", { name: /^chleb, 1/ })).toBeVisible();
    const milk = page.getByRole("region", { name: "Termin się kończy" }).getByRole("listitem").filter({ hasText: "mleko" });
    await expect(milk).toContainText("za 2 dni");
    await expect(milk).toHaveAttribute("data-tone", "warn");
  });

  await test.step("Karta „Zapasy: termin się kończy” na Pulpicie", async () => {
    await page.goto(`/?dom=${householdId}`);
    const main = page.getByRole("main");
    await main.getByText("Dostosuj", { exact: true }).click();
    const editor = page.getByRole("form", { name: "Dostosuj Pulpit" });
    await expect(editor.getByText("Produkty w domu po terminie", { exact: false })).toBeVisible();
    await editor.getByRole("checkbox", { name: "Zapasy: termin się kończy" }).check();
    await editor.getByRole("button", { name: "Zapisz układ" }).click();
    await expect(editor.getByRole("status")).toHaveText("Zapisano układ Pulpitu.");
    await editor.getByRole("button", { name: "Zamknij" }).click();
    const widget = main.locator('[data-widget="pantry-expiring"]').getByRole("region", { name: "Termin się kończy" });
    const milk = widget.getByRole("listitem").filter({ hasText: "mleko" });
    await expect(milk).toContainText("2 l");
    await expect(milk).toContainText("za 2 dni");
    await expect(milk).toHaveAttribute("data-tone", "warn");
    await expect(widget.getByRole("listitem")).toHaveCount(1);
    await expect(widget.getByRole("link", { name: /Wszystkie zapasy/ })).toHaveAttribute("href", pantryUrl);
    await page.setViewportSize({ width: 360, height: 780 });
    await noHorizontalScroll(page, 360);
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await test.step("Bez JavaScriptu przeniesienie działa, a powtórzone żądanie nie podwaja stanu", async () => {
    await page.goto(listUrl);
    await addToList(page, "ryż 1 kg");
    await page.getByRole("button", { name: "ryż, 1 kg", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Kupione (3)" })).toBeVisible();
    await allSent(page);

    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.goto(listUrl);
      await plain.getByRole("heading", { name: "Kupione (3)" }).click();
      await plain.getByText("Przenieś do zapasów", { exact: true }).click();
      const sheet = transferSheet(plain);
      // Only what is not in the pantry yet.
      await expect(sheet.getByRole("list", { name: "Kupione do przeniesienia" }).getByRole("listitem")).toHaveCount(1);
      await expect(sheet.getByLabel("Ilość: ryż")).toHaveValue("1");
      await expect(sheet.getByLabel("Jednostka: ryż")).toHaveValue("kg");
      const posted = plain.waitForRequest((request) => request.method() === "POST");
      await sheet.getByRole("button", { name: "Przenieś 1 pozycję" }).click();
      await expect(plain.getByText("Przeniesiono 1 pozycję do zapasów.")).toBeVisible();
      await expect(plain.getByText("Przenieś do zapasów", { exact: true })).toHaveCount(0);

      // The same submit again (a double tap, a resent form) carries the same request key: the stock stays as it is.
      const replay = await plain.request.fetch(await posted);
      expect(replay.ok()).toBe(true);
      expect(await replay.text()).toContain("To przeniesienie było już zapisane.");
    } finally {
      await noScript.close();
    }

    await page.goto(pantryUrl);
    await expect(place(page, "Szafka").getByRole("button", { name: "ryż, 1 kg", exact: true })).toBeVisible();
    await expect(place(page, "Lodówka").getByRole("button", { name: "mleko, 2 l", exact: true })).toBeVisible();
  });

  await test.step("Mleko zużyte do zera wraca na listę zakupów", async () => {
    for (const left of ["1,5 l", "1 l", "0,5 l"]) {
      await page.getByRole("button", { name: "Zmniejsz: mleko" }).click();
      await expect(page.getByRole("button", { name: `mleko, ${left}`, exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Zmniejsz: mleko" }).click();
    await expect(page.getByRole("button", { name: /^mleko,/ })).toHaveCount(0);
    await page.getByRole("heading", { name: "Skończyło się (1)" }).click();
    await page.getByRole("button", { name: "Dodaj do listy zakupów: mleko" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Dodano „mleko” do listy zakupów." })).toBeVisible();
    await page.getByRole("link", { name: "Przejdź do listy" }).click();
    await expect(page).toHaveURL(listUrl);
    // A new item to buy; the bought one already in the pantry stays apart in "Kupione".
    await expect(place(page, "Nabiał").getByRole("button", { name: /^mleko/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Kupione (3)" })).toBeVisible();
  });

  await test.step("Przeniesienie nie zapisuje wydatku, a Wyczyść kupione tylko sprząta", async () => {
    // Moving to the pantry and settling with an expense are independent.
    const bar = page.getByRole("region", { name: "Kupione bez wydatku" });
    await expect(bar).toContainText("3 kupione bez wydatku");
    await page.getByRole("heading", { name: "Kupione (3)" }).click();
    await page.getByText("Wyczyść kupione", { exact: true }).click();
    const confirm = page.getByRole("form", { name: "Potwierdź czyszczenie kupionych" });
    await expect(confirm).toContainText("Żadna z nich nie ma wydatku.");
    await confirm.getByRole("button", { name: "Tak, wyczyść" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 3 pozycje." })).toBeVisible();
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0);
    await expect(page.getByText("Przeniesiono", { exact: false })).toHaveCount(0);
    await page.goto(pantryUrl);
    await expect(place(page, "Szafka").getByRole("button", { name: "ryż, 1 kg", exact: true })).toBeVisible();
  });
});
