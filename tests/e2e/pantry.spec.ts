import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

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
const batches = (page: Page, name: string) => page.getByRole("list", { name: `Partie: ${name}` }).getByRole("listitem");

async function quickAdd(page: Page, text: string, expiresOn = "") {
  const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  await form.getByLabel("Termin").fill(expiresOn);
  const field = form.getByLabel("Dodaj do zapasów", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");
  await expect(field).toHaveValue("");
  // Date and place do not carry over to the next product.
  await expect(form.getByLabel("Termin")).toHaveValue("");
}

test("zapasy: szybkie dodawanie, terminy, partie, konflikt, skończone produkty i lista zakupów", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.goto("/logowanie");
  await signup(page, "Ula testowa", `pantry-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa zapasy tylko zapraszają do jego utworzenia", async () => {
    await page.locator(".shell-sidebar").getByRole("link", { name: "Zapasy" }).click();
    await expect(page).toHaveURL("/zapasy");
    await expect(page.getByRole("heading", { name: "Zapasy są wspólne dla gospodarstwa" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Utwórz gospodarstwo" })).toHaveAttribute("href", "/gospodarstwo");
    await expect(page.getByLabel("Dodaj do zapasów", { exact: true })).toHaveCount(0);
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom ze spiżarnią");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const pantryUrl = `/zapasy?dom=${householdId}`;

  await test.step("Pusta spiżarnia", async () => {
    await page.goto(pantryUrl);
    await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Zapasy" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Zapasy są puste" })).toBeVisible();
    await expect(page.getByText("Dodaj pierwsze produkty, np. „jajka 10”.", { exact: false })).toBeVisible();
  });

  await test.step("Mleko z terminem za 2 dni trafia do lodówki i na górę", async () => {
    await quickAdd(page, "mleko 2 l", warsawDay(2));
    await expect(place(page, "Lodówka").getByRole("button", { name: "mleko, 2 l", exact: true })).toBeVisible();
    const expiring = page.getByRole("region", { name: "Termin się kończy" });
    const milk = expiring.getByRole("listitem").filter({ hasText: "mleko" });
    await expect(milk).toContainText("za 2 dni");
    await expect(milk).toHaveAttribute("data-tone", "warn");
    await expect(page.getByRole("heading", { name: "Zapasy są puste" })).toHaveCount(0);
  });

  await test.step("Druga partia z późniejszym terminem sumuje się w produkcie", async () => {
    await quickAdd(page, "mleko 1 l", warsawDay(10));
    await quickAdd(page, "ser żółty 300 g", warsawDay(5));
    const expiring = page.getByRole("region", { name: "Termin się kończy" });
    await expect(expiring.getByRole("listitem").filter({ hasText: "ser żółty" })).toHaveAttribute("data-tone", "calm");
    await expect(expiring.getByRole("listitem").filter({ hasText: "ser żółty" })).toContainText("za 5 dni");
    // An entry in "Termin się kończy" opens the product in its place and moves focus there.
    await expiring.getByRole("button", { name: /^ser żółty/ }).click();
    const cheese = place(page, "Lodówka").getByRole("button", { name: "ser żółty, 300 g", exact: true });
    await expect(cheese).toHaveAttribute("aria-expanded", "true");
    await expect(cheese).toBeFocused();
    await expect(batches(page, "ser żółty")).toHaveCount(1);
    const milk = page.getByRole("button", { name: "mleko, 3 l", exact: true });
    await expect(milk).toBeVisible();
    await expect(page.getByRole("region", { name: "Termin się kończy" }).getByRole("listitem").filter({ hasText: "mleko" }))
      .toContainText("2 l");
    await milk.click();
    await expect(milk).toHaveAttribute("aria-expanded", "true");
    await expect(batches(page, "mleko")).toHaveCount(2);
    await expect(batches(page, "mleko").first()).toContainText("2 l");
  });

  await test.step("Minus odejmuje 0,5 l z partii o najbliższym terminie", async () => {
    await page.getByRole("button", { name: "Zmniejsz: mleko" }).click();
    await expect(page.getByRole("button", { name: "mleko, 2,5 l", exact: true })).toBeVisible();
    await expect(batches(page, "mleko").first()).toContainText("1,5 l");
    await expect(batches(page, "mleko").last()).toContainText("1 l");
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole("button", { name: "mleko, 2,5 l", exact: true })).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await page.getByRole("button", { name: "Zwiększ: ser żółty" }).click();
    await expect(page.getByRole("button", { name: "ser żółty, 400 g", exact: true })).toBeVisible();
  });

  await test.step("Edycja partii", async () => {
    await page.getByRole("button", { name: "mleko, 2,5 l", exact: true }).click();
    await batches(page, "mleko").last().getByRole("button", { name: /^Edytuj partię: mleko, 1 l/ }).click();
    const editor = page.getByRole("form", { name: "Edytuj partię: mleko" });
    await expect(editor.getByLabel("Ilość")).toHaveValue("1");
    await editor.getByLabel("Ilość").fill("2");
    await editor.getByRole("button", { name: "Zapisz" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("button", { name: "mleko, 3,5 l", exact: true })).toBeVisible();
    await expect(batches(page, "mleko").last()).toContainText("2 l");
  });

  await test.step("Nieaktualna edycja pokazuje konflikt i pozwala zapisać ponownie", async () => {
    await batches(page, "mleko").first().getByRole("button", { name: /^Edytuj partię: mleko, 1,5 l/ }).click();
    const editor = page.getByRole("form", { name: "Edytuj partię: mleko" });
    await editor.getByLabel("Ilość").fill("0,5");

    const other = await browser.newContext({ viewport: { width: 360, height: 780 }, storageState: await page.context().storageState() });
    try {
      const phone = await other.newPage();
      await phone.goto(pantryUrl);
      await phone.getByRole("button", { name: "mleko, 3,5 l", exact: true }).click();
      await batches(phone, "mleko").first().getByRole("button", { name: /^Edytuj partię: mleko, 1,5 l/ }).click();
      const phoneEditor = phone.getByRole("form", { name: "Edytuj partię: mleko" });
      await phoneEditor.getByLabel("Ilość").fill("1");
      await noHorizontalScroll(phone, 360);
      await phoneEditor.getByRole("button", { name: "Zapisz" }).click();
      await expect(phone.getByRole("button", { name: "mleko, 3 l", exact: true })).toBeVisible();
      await noHorizontalScroll(phone, 360);
    } finally {
      await other.close();
    }

    await editor.getByRole("button", { name: "Zapisz" }).click();
    const conflict = editor.getByRole("alert");
    await expect(conflict).toContainText("Ktoś zmienił tę partię w międzyczasie.");
    await expect(conflict).toContainText("Teraz zapisane: 1 l");
    await expect(editor.getByLabel("Ilość")).toHaveValue("0,5");
    await editor.getByRole("button", { name: "Zapisz" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("button", { name: "mleko, 2,5 l", exact: true })).toBeVisible();
  });

  await test.step("Zużyte do zera trafia do „Skończyło się”, a stamtąd na listę zakupów", async () => {
    for (const left of ["2 l", "1,5 l", "1 l", "0,5 l"]) {
      await page.getByRole("button", { name: "Zmniejsz: mleko" }).click();
      await expect(page.getByRole("button", { name: `mleko, ${left}`, exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Zmniejsz: mleko" }).click();
    await expect(page.getByRole("button", { name: /^mleko,/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Termin się kończy" }).getByRole("listitem").filter({ hasText: "mleko" })).toHaveCount(0);
    await page.getByRole("heading", { name: "Skończyło się (1)" }).click();
    await page.getByRole("button", { name: "Dodaj do listy zakupów: mleko" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Dodano „mleko” do listy zakupów." })).toBeVisible();
    await page.getByRole("link", { name: "Przejdź do listy" }).click();
    await expect(page).toHaveURL(`/zakupy?dom=${householdId}`);
    await expect(page.getByRole("button", { name: /^mleko/ })).toBeVisible();
  });

  await test.step("Usuwanie partii i produktu z potwierdzeniem", async () => {
    await page.goto(pantryUrl);
    await page.getByRole("button", { name: "ser żółty, 400 g", exact: true }).click();
    await batches(page, "ser żółty").first().getByRole("button", { name: /^Edytuj partię: ser żółty/ }).click();
    await page.getByText("Usuń partię", { exact: true }).click();
    const confirmBatch = page.getByRole("form", { name: "Potwierdź usunięcie partii: ser żółty" });
    await expect(confirmBatch).toContainText("Usunąć tę partię (400 g · do");
    await confirmBatch.getByRole("button", { name: "Tak, usuń" }).click();
    await expect(page.getByRole("button", { name: /^ser żółty,/ })).toHaveCount(0);

    await page.getByRole("heading", { name: "Skończyło się (1)" }).click();
    await page.getByRole("button", { name: "Usuń: mleko" }).click();
    const confirm = page.getByRole("form", { name: "Potwierdź usunięcie: mleko" });
    await confirm.getByRole("button", { name: "Anuluj" }).click();
    await expect(confirm).toHaveCount(0);
    await page.getByRole("button", { name: "Usuń: mleko" }).click();
    await page.getByRole("form", { name: "Potwierdź usunięcie: mleko" }).getByRole("button", { name: "Tak, usuń" }).click();
    await expect(page.getByRole("heading", { name: "Zapasy są puste" })).toBeVisible();
  });

  await test.step("Bez JavaScriptu szybkie dodawanie też działa", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.goto(pantryUrl);
      await plain.getByLabel("Dodaj do zapasów", { exact: true }).fill("ryż 1 kg");
      await plain.getByLabel("Miejsce").selectOption("szafka");
      await plain.getByLabel("Dodaj do zapasów", { exact: true }).press("Enter");
      await expect(place(plain, "Szafka").getByText("ryż", { exact: true })).toBeVisible();
    } finally {
      await noScript.close();
    }
  });
});
