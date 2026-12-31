import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";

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
const cards = (page: Page) => page.getByRole("list", { name: "Przepisy z tego, co mam" }).getByRole("article");
/**
 * The batch is due tomorrow in Warsaw. If the run crosses Warsaw midnight between adding it and reading the page,
 * the app (rightly) says "dziś"; both are the same "≤ 3 dni" tone, so the test accepts either word.
 */
const tomorrowWords = "(jutro|dziś)";
const longName = "mleko kokosowe bez dodatku cukru do kawy i deserów z ekstraktem waniliowym";

test("przepisy z tego, co mam: odmiany, termin na górze, braki na listę zakupów, wejście z Zapasów", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.goto("/logowanie");
  await signup(page, "Ola testowa", `from-pantry-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z lodówką");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const viewUrl = `/przepisy?dom=${householdId}&widok=z-zapasow`;

  await test.step("Przepisy wklejone tak, jak pisze się je naturalnie (dopełniacz), zapasy w mianowniku", async () => {
    // Alphabetically first and fully covered, but uses nothing that is about to expire.
    await createRecipe(page, householdId, "Fasolka z ryżem", "200 g ryżu\n400 g fasoli");
    await createRecipe(page, householdId, "Naleśniki z koperkiem", "500 ml mleka\n3 jajka\n200 ml śmietany\nkoperek\nsól do smaku", "sól");
    await createRecipe(page, householdId, "Deser kokosowy z bardzo długą nazwą, który zawija się na telefonie bez przewijania",
      `400 ml ${longName}\n2 jajka\n50 g wiórków`);
    await createRecipe(page, householdId, "Sushi", "200 g łososia");
    await page.goto(`/zapasy?dom=${householdId}`);
    await addToPantry(page, "mleko 1 l", warsawDay(1));
    await addToPantry(page, `${longName} 1 l`, warsawDay(5));
    await addToPantry(page, "jajka 10");
    await addToPantry(page, "ryż 1 kg");
    await addToPantry(page, "fasola 1 opak. po 500 g");
  });

  await test.step("Widok „Z tego, co mam”: przepis z mlekiem na górze, z terminem i brakami", async () => {
    await page.goto(`/przepisy?dom=${householdId}`);
    await page.getByRole("navigation", { name: "Widok przepisów" }).getByRole("link", { name: "Z tego, co mam" }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.getByRole("link", { name: "Z tego, co mam" })).toHaveAttribute("aria-current", "page");

    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).getByRole("heading")).toHaveText([
      "Naleśniki z koperkiem", "Deser kokosowy z bardzo długą nazwą, który zawija się na telefonie bez przewijania", "Fasolka z ryżem",
    ]);
    const pancakes = card(page, "Naleśniki z koperkiem");
    await expect(pancakes).toContainText("Masz w domu 2 z 4 składników");
    await expect(pancakes).toContainText(new RegExp(`Zużyje: mleko — ${tomorrowWords}`));
    await expect(pancakes.locator("[data-tone]")).toHaveAttribute("data-tone", "warn");
    await expect(pancakes).toContainText("Brakuje: śmietany, koperek");
    await expect(card(page, "Fasolka z ryżem")).toContainText("Masz w domu 2 z 2 składników");
    await expect(card(page, "Fasolka z ryżem")).toContainText("Każdy składnik jest w domu.");
    await expect(card(page, "Sushi")).toHaveCount(0);
    // Cards are light: no shopping sheet until one is asked for.
    await expect(page.getByRole("form", { name: "Dodaj do listy zakupów" })).toHaveCount(0);
    await noHorizontalScroll(page, 1280);
  });

  await test.step("„Dodaj braki do listy zakupów” otwiera jeden arkusz z zaznaczonymi brakami i dodaje tylko je", async () => {
    await card(page, "Naleśniki z koperkiem").getByRole("link", { name: "Dodaj braki do listy zakupów: Naleśniki z koperkiem" }).click();
    await expect(page).toHaveURL(/[?&]braki=[0-9a-f-]{36}/);
    const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Kup: śmietany")).toBeChecked();
    await expect(sheet.getByLabel("Kup: koperek")).toBeChecked();
    await expect(sheet.getByLabel("Kup: mleka")).not.toBeChecked();
    await expect(sheet.getByLabel("Kup: jajka")).not.toBeChecked();
    await expect(sheet.getByLabel("Kup: sól")).not.toBeChecked();
    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.getByText("Dodano 2 pozycje z przepisu „Naleśniki z koperkiem”.")).toBeVisible();
    await sheet.getByRole("link", { name: "Zamknij" }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(page.getByRole("form", { name: "Dodaj do listy zakupów" })).toHaveCount(0);

    await page.goto(`/zakupy?dom=${householdId}`);
    await expect(page.getByRole("button", { name: "Edytuj: śmietany" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edytuj: koperek" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Edytuj: (mleka|jajka|sól)/ })).toHaveCount(0);
  });

  await test.step("Z Zapasów „Przepisy z tym produktem” filtruje po produkcie, także w innej odmianie", async () => {
    await page.goto(`/zapasy?dom=${householdId}`);
    await page.getByRole("region", { name: "Termin się kończy" })
      .getByRole("link", { name: "Przepisy z tym produktem: mleko", exact: true }).click();
    await expect(page).toHaveURL(`${viewUrl}&produkt=mleko`);
    await expect(page.getByText("Przepisy z produktem „mleko”: 1")).toBeVisible();
    await expect(cards(page)).toHaveCount(1);
    await expect(card(page, "Naleśniki z koperkiem")).toBeVisible();
    await page.getByRole("link", { name: "Pokaż wszystkie", exact: true }).click();
    await expect(page).toHaveURL(viewUrl);
    await expect(cards(page)).toHaveCount(3);
  });

  await test.step("Telefon bez JavaScriptu: długie nazwy się zawijają, braki dodają się i wynik jest widoczny", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      await context.addCookies(await page.context().cookies());
      const plain = await context.newPage();
      await plain.goto(viewUrl);
      await noHorizontalScroll(plain, 390);
      for (const box of await cards(plain).evaluateAll((items) => items.map((item) => item.getBoundingClientRect().right))) {
        expect(box).toBeLessThanOrEqual(390);
      }
      await expect(card(plain, "Deser kokosowy z bardzo długą nazwą, który zawija się na telefonie bez przewijania"))
        .toContainText(`Zużyje: ${longName} — za 5 dni`);
      // The bar's "Dodaj" knows the module only with JavaScript, so the header keeps its button.
      await expect(plain.getByRole("link", { name: "Dodaj przepis" })).toBeVisible();

      await card(plain, "Naleśniki z koperkiem").getByRole("link", { name: /^Dodaj braki do listy zakupów/ }).click();
      const sheet = plain.getByRole("form", { name: "Dodaj do listy zakupów" });
      await expect(sheet).toBeVisible();
      // Without JavaScript the fields cannot change what is sent, so they are disabled: what you see is what is added.
      await expect(sheet.getByLabel("Kup: śmietany")).toBeChecked();
      await expect(sheet.getByLabel("Kup: śmietany")).toBeDisabled();
      await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
      await expect(plain.getByRole("form", { name: "Dodaj do listy zakupów" }).getByText("Dodano 2 pozycje z przepisu „Naleśniki z koperkiem”."))
        .toBeVisible();
      await plain.getByRole("form", { name: "Dodaj do listy zakupów" }).getByRole("link", { name: "Zamknij" }).click();
      await expect(plain).toHaveURL(viewUrl);
      await expect(plain.getByRole("form", { name: "Dodaj do listy zakupów" })).toHaveCount(0);
      await expect(card(plain, "Naleśniki z koperkiem")).toBeVisible();

      await plain.goto(`/zakupy?dom=${householdId}`);
      await expect(plain.getByRole("listitem").filter({ has: plain.getByRole("button", { name: "Edytuj: śmietany" }) }))
        .toContainText("400 ml");
      await expect(plain.getByRole("button", { name: /^Edytuj: (mleka|jajka|sól)/ })).toHaveCount(0);

      await plain.goto(`${viewUrl}&produkt=pomidory`);
      await expect(plain.getByRole("heading", { name: "Nic do ugotowania z „pomidory”" })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
