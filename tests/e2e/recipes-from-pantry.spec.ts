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

async function createRecipe(page: Page, householdId: string, title: string, ingredients: string, atHome?: string) {
  await page.goto(`/przepisy/nowy?dom=${householdId}`);
  const form = page.getByRole("form", { name: "Nowy przepis" });
  await form.getByLabel("Nazwa przepisu").fill(title);
  await form.getByLabel("Porcje").fill("2");
  await form.getByLabel("Lista składników").fill(ingredients);
  await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
  if (atHome) await form.getByLabel(`zwykle w domu (${atHome})`).check();
  await form.getByLabel("Przygotowanie").fill("Ugotuj.");
  await form.getByRole("button", { name: "Zapisz przepis" }).click();
  await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
}

async function addToPantry(page: Page, text: string, expiresOn = "") {
  const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  await form.getByLabel("Termin").fill(expiresOn);
  const field = form.getByLabel("Dodaj do zapasów", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");
  await expect(field).toHaveValue("");
}

const card = (page: Page, title: string) => page.getByRole("article", { name: title });

test("przepisy z tego, co mam: termin na górze, braki na listę zakupów, wejście z Zapasów", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto("/logowanie");
  await signup(page, "Ola testowa", `from-pantry-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z lodówką");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const viewUrl = `/przepisy?dom=${householdId}&widok=z-zapasow`;

  await test.step("Przepisy i zapasy: mleko z terminem jutro w innej jednostce niż w przepisie", async () => {
    // Alphabetically first and fully covered, but uses nothing that is about to expire.
    await createRecipe(page, householdId, "Fasolka z ryżem", "200 g ryż\n400 g fasola");
    await createRecipe(page, householdId, "Naleśniki z koperkiem", "500 ml Mleko\n3 jajka\n200 ml śmietana\nkoperek\nsól do smaku", "sól");
    await createRecipe(page, householdId, "Sushi", "200 g łosoś");
    await page.goto(`/zapasy?dom=${householdId}`);
    await addToPantry(page, "mleko 1 l", warsawDay(1));
    await addToPantry(page, "jajka 10");
    await addToPantry(page, "ryż 1 kg");
    await addToPantry(page, "fasola 2");
  });

  await test.step("Widok „Z tego, co mam”: przepis z mlekiem na górze, z terminem i brakami", async () => {
    await page.goto(`/przepisy?dom=${householdId}`);
    await page.getByRole("navigation", { name: "Widok przepisów" }).getByRole("link", { name: "Z tego, co mam" }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.getByRole("link", { name: "Z tego, co mam" })).toHaveAttribute("aria-current", "page");

    const cards = page.getByRole("list", { name: "Przepisy z tego, co mam" }).getByRole("article");
    await expect(cards).toHaveCount(2);
    await expect(cards.first().getByRole("heading")).toHaveText("Naleśniki z koperkiem");
    const pancakes = card(page, "Naleśniki z koperkiem");
    await expect(pancakes).toContainText("Masz 2 z 4 składników");
    await expect(pancakes).toContainText("Zużyje: mleko — jutro");
    await expect(pancakes.locator("[data-tone]")).toHaveAttribute("data-tone", "warn");
    await expect(pancakes).toContainText("Brakuje: śmietana, koperek");
    await expect(card(page, "Fasolka z ryżem")).toContainText("Masz 2 z 2 składników");
    await expect(card(page, "Fasolka z ryżem")).toContainText("Masz wszystko, czego trzeba.");
    await expect(card(page, "Sushi")).toHaveCount(0);
    await noHorizontalScroll(page, 1280);
  });

  await test.step("„Dodaj braki do listy zakupów” zaznacza i dodaje tylko braki", async () => {
    const pancakes = card(page, "Naleśniki z koperkiem");
    await pancakes.getByText("Dodaj braki do listy zakupów", { exact: true }).click();
    const sheet = pancakes.getByRole("form", { name: "Dodaj do listy zakupów" });
    await expect(sheet.getByLabel("Kup: śmietana")).toBeChecked();
    await expect(sheet.getByLabel("Kup: koperek")).toBeChecked();
    await expect(sheet.getByLabel("Kup: Mleko")).not.toBeChecked();
    await expect(sheet.getByLabel("Kup: jajka")).not.toBeChecked();
    await expect(sheet.getByLabel("Kup: sól")).not.toBeChecked();
    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.locator(".list-sheet-notice")).toContainText("Dodano 2 pozycje z przepisu „Naleśniki z koperkiem”.");

    await page.goto(`/zakupy?dom=${householdId}`);
    await expect(page.getByRole("button", { name: "Edytuj: śmietana" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edytuj: koperek" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Edytuj: (Mleko|jajka|sól)/ })).toHaveCount(0);
  });

  await test.step("Z Zapasów „Przepisy z tym produktem” filtruje po produkcie", async () => {
    await page.goto(`/zapasy?dom=${householdId}`);
    const milk = page.getByRole("region", { name: "Termin się kończy" }).getByRole("listitem").filter({ hasText: "mleko" });
    await milk.getByRole("link", { name: "Przepisy z tym produktem: mleko" }).click();
    await expect(page).toHaveURL(`${viewUrl}&produkt=mleko`);
    await expect(page.getByText("Przepisy z produktem „mleko”: 1")).toBeVisible();
    await expect(page.getByRole("list", { name: "Przepisy z tego, co mam" }).getByRole("article")).toHaveCount(1);
    await expect(card(page, "Naleśniki z koperkiem")).toBeVisible();
    await page.getByRole("link", { name: "Pokaż wszystkie", exact: true }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.getByRole("list", { name: "Przepisy z tego, co mam" }).getByRole("article")).toHaveCount(2);
  });

  await test.step("Telefon i bez JavaScriptu: ten sam widok z adresu", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      await context.addCookies(await page.context().cookies());
      const plain = await context.newPage();
      await plain.goto(`${viewUrl}&produkt=MLEKO`);
      await expect(card(plain, "Naleśniki z koperkiem")).toContainText("Zużyje: mleko — jutro");
      await expect(card(plain, "Fasolka z ryżem")).toHaveCount(0);
      await noHorizontalScroll(plain, 390);

      // Without JavaScript the sheet submits its server-rendered selection: the missing products only.
      const pancakes = card(plain, "Naleśniki z koperkiem");
      await pancakes.getByText("Dodaj braki do listy zakupów", { exact: true }).click();
      await pancakes.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
      // The page comes back with the sheet closed; the notice is inside it.
      await expect(plain.getByText("Dodano 2 pozycje z przepisu „Naleśniki z koperkiem”.")).toBeAttached();
      await plain.goto(`/zakupy?dom=${householdId}`);
      await expect(plain.getByRole("listitem").filter({ has: plain.getByRole("button", { name: "Edytuj: śmietana" }) }))
        .toContainText("400 ml");
      await expect(plain.getByRole("button", { name: /^Edytuj: (Mleko|jajka|sól)/ })).toHaveCount(0);

      await plain.goto(`${viewUrl}&produkt=pomidory`);
      await expect(plain.getByRole("heading", { name: "Nic do ugotowania z „pomidory”" })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
