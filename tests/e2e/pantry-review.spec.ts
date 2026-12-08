import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function quickAdd(page: Page, text: string) {
  const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
  const field = form.getByLabel("Dodaj do zapasów", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");
  await expect(field).toHaveValue("");
}

const quantity = (page: Page, name: string) => page.getByLabel(`Ilość: ${name}`, { exact: true });
const review = (page: Page) => page.getByRole("form", { name: "Przegląd zapasów" });
const saveButton = (page: Page) => page.getByRole("button", { name: "Zapisz przegląd" });
const place = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** Whether leaving the page now would ask first. */
const leaveGuarded = (page: Page) => page.evaluate(() => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});

test("przegląd zapasów: wiele zmian naraz, dopisywanie, konflikt, powtórzone wysłanie i bez JavaScriptu", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.goto("/logowanie");
  await signup(page, "Wiktor przeglądowy", `pantry-review-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa przegląd tylko zaprasza do jego utworzenia", async () => {
    await page.goto("/zapasy/przeglad");
    await expect(page.getByRole("heading", { name: "Przegląd robi się dla gospodarstwa" })).toBeVisible();
    await expect(saveButton(page)).toHaveCount(0);
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z lodówką");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const pantryUrl = `/zapasy?dom=${householdId}`;
  const reviewUrl = `/zapasy/przeglad?dom=${householdId}`;

  await page.goto(pantryUrl);
  for (const text of ["mleko 2 l", "ser żółty 300 g", "jogurt 4", "masło 1"]) await quickAdd(page, text);

  await test.step("Wejście z nagłówka Zapasów", async () => {
    await page.getByRole("link", { name: "Przegląd zapasów" }).click();
    await expect(page).toHaveURL(reviewUrl);
    await expect(page.getByRole("heading", { name: "Przegląd zapasów", level: 1 })).toBeVisible();
    await expect(place(page, "Lodówka")).toBeVisible();
    await expect(quantity(page, "mleko")).toHaveValue("2");
    await expect(review(page).getByText("Zmienione: 0")).toBeVisible();
    expect(await leaveGuarded(page)).toBe(false);
  });

  let replay: { url: string; headers: Record<string, string>; body: string } | undefined;

  await test.step("Dwie ilości, jedno wyzerowanie i dopisany chleb jednym zapisem", async () => {
    await quantity(page, "mleko").fill("1,5");
    await quantity(page, "ser żółty").fill("150");
    await page.getByRole("button", { name: "Wyzeruj: jogurt", exact: true }).click();
    await expect(quantity(page, "jogurt")).toHaveValue("0");
    await expect(page.getByRole("listitem").filter({ has: quantity(page, "mleko") })).toContainText("zmienione");
    await page.getByLabel("Dopisz brakujące").fill("chleb 1");
    await expect(review(page).getByText("Zmienione: 3, do dopisania: 1")).toBeVisible();
    expect(await leaveGuarded(page)).toBe(true);

    const request = page.waitForRequest((sent) => sent.method() === "POST" && "next-action" in sent.headers());
    await saveButton(page).click();
    const sent = await request;
    replay = { url: sent.url(), headers: await sent.allHeaders(), body: sent.postData() ?? "" };

    await expect(review(page).getByRole("status")).toHaveText("Zapisano przegląd: 4 zmiany.");
    await expect(review(page).getByText("Zmienione: 0")).toBeVisible();
    await expect(page.getByLabel("Dopisz brakujące")).toHaveValue("");
    await expect(quantity(page, "mleko")).toHaveValue("1,5");
    await expect(quantity(page, "chleb")).toHaveValue("1");
    expect(await leaveGuarded(page)).toBe(false);
  });

  await test.step("Ten sam wiersz zmieniony jeszcze raz zapisuje się bez konfliktu z własnym zapisem", async () => {
    await quantity(page, "mleko").fill("1");
    await saveButton(page).click();
    await expect(review(page).getByRole("status")).toHaveText("Zapisano przegląd: 1 zmianę.");
    await expect(page.locator(".pantry-review-conflict")).toHaveCount(0);
  });

  await test.step("To samo wysłanie powtórzone nie dopisuje chleba drugi raz", async () => {
    const { url, headers, body } = replay!;
    const answer = await page.evaluate(async ({ url, headers, body }) => {
      const forwarded = Object.fromEntries(Object.entries(headers).filter(([name]) =>
        name === "content-type" || name === "accept" || name.startsWith("next-")));
      const response = await fetch(url, { method: "POST", headers: forwarded, body });
      return { status: response.status, text: await response.text() };
    }, { url, headers, body });
    expect(answer.status).toBe(200);
    expect(answer.text).toContain("Ten przegląd był już zapisany.");

    await page.goto(pantryUrl);
    await expect(place(page, "Lodówka").getByRole("button", { name: "mleko, 1 l", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "ser żółty, 150 g", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "chleb, 1", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^chleb, / })).toHaveCount(1);
    const usedUp = page.locator(".pantry-used-up");
    await expect(usedUp.getByRole("heading", { name: "Skończyło się (1)" })).toBeVisible();
    await usedUp.locator("summary").click();
    await expect(usedUp).toContainText("jogurt");
  });

  await test.step("Konflikt: domownik zmienia masło, zanim przegląd się zapisze", async () => {
    await page.goto(reviewUrl);
    await quantity(page, "masło").fill("3");
    await quantity(page, "ser żółty").fill("100");
    await page.getByLabel("Dopisz brakujące").fill("kawa 1");

    const other = await browser.newContext({ storageState: await page.context().storageState() });
    const otherPage = await other.newPage();
    await otherPage.goto(pantryUrl);
    await otherPage.getByRole("button", { name: "Zwiększ: masło" }).click();
    await expect(otherPage.getByRole("button", { name: "masło, 2", exact: true })).toBeVisible();
    await expect.poll(async () => {
      await otherPage.reload();
      return otherPage.getByRole("button", { name: "masło, 2", exact: true }).count();
    }).toBe(1);
    await other.close();

    await saveButton(page).click();
    const conflict = page.getByRole("group", { name: "Konflikt: masło" });
    await expect(conflict).toContainText("Ktoś zmienił w międzyczasie: teraz 2, Ty chciałeś 3.");
    await expect(review(page).getByRole("alert")).toHaveText("Część pozycji zmienił ktoś inny. Sprawdź je i zapisz ponownie.");
    await expect(quantity(page, "masło")).toHaveValue("3");
    await expect(quantity(page, "ser żółty")).toHaveValue("100");
    await expect(review(page).getByText("Zmienione: 1")).toBeVisible();
    // The addition went in with the saved changes, so it is not waiting to be sent again.
    await expect(page.getByLabel("Dopisz brakujące")).toHaveValue("");

    await conflict.getByRole("button", { name: "Zapisz moją" }).click();
    await expect(conflict).toHaveCount(0);
    await expect(review(page).getByText("Zmienione: 1")).toBeVisible();
    await saveButton(page).click();
    await expect(review(page).getByRole("status")).toHaveText("Zapisano przegląd: 1 zmianę.");

    await page.goto(pantryUrl);
    await expect(page.getByRole("button", { name: "masło, 3", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "ser żółty, 100 g", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "kawa, 1", exact: true })).toBeVisible();
  });

  await test.step("Konflikt: zostaw ich wartość", async () => {
    await page.goto(reviewUrl);
    await quantity(page, "masło").fill("5");
    const other = await browser.newContext({ storageState: await page.context().storageState() });
    const otherPage = await other.newPage();
    await otherPage.goto(pantryUrl);
    await otherPage.getByRole("button", { name: "Zmniejsz: masło" }).click();
    await expect.poll(async () => {
      await otherPage.reload();
      return otherPage.getByRole("button", { name: "masło, 2", exact: true }).count();
    }).toBe(1);
    await other.close();

    await saveButton(page).click();
    const conflict = page.getByRole("group", { name: "Konflikt: masło" });
    await expect(conflict).toContainText("teraz 2, Ty chciałeś 5.");
    await conflict.getByRole("button", { name: "Zostaw ich wartość" }).click();
    await expect(quantity(page, "masło")).toHaveValue("2");
    await expect(review(page).getByText("Zmienione: 0")).toBeVisible();
  });

  await test.step("Partia usunięta w międzyczasie znika z przeglądu, reszta się zapisuje", async () => {
    await page.goto(reviewUrl);
    await quantity(page, "jogurt").fill("2");
    await quantity(page, "ser żółty").fill("80");

    const other = await browser.newContext({ storageState: await page.context().storageState() });
    const otherPage = await other.newPage();
    await otherPage.goto(pantryUrl);
    await otherPage.getByRole("heading", { name: "Skończyło się (1)" }).click();
    await otherPage.getByRole("button", { name: "Usuń: jogurt" }).click();
    await otherPage.getByRole("form", { name: "Potwierdź usunięcie: jogurt" }).getByRole("button", { name: "Tak, usuń" }).click();
    await expect(otherPage.locator(".pantry-used-up")).toHaveCount(0);
    await other.close();

    await saveButton(page).click();
    await expect(review(page).getByText("Ta partia została usunięta: jogurt.")).toBeVisible();
    await expect(quantity(page, "jogurt")).toHaveCount(0);
    await expect(quantity(page, "ser żółty")).toHaveValue("80");
    await expect(review(page).getByText("Zmienione: 0")).toBeVisible();

    await page.goto(pantryUrl);
    await expect(page.getByRole("button", { name: "ser żółty, 80 g", exact: true })).toBeVisible();
  });

  await test.step("Bez JavaScriptu zapis jednej zmiany też działa", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    const plain = await noScript.newPage();
    await plain.goto(reviewUrl);
    await quantity(plain, "mleko").fill("0,5");
    await saveButton(plain).click();
    await expect(plain.getByText("Zapisano przegląd: 1 zmianę.")).toBeVisible();
    await expect(quantity(plain, "mleko")).toHaveValue("0,5");
    await noScript.close();

    await page.goto(pantryUrl);
    await expect(place(page, "Lodówka").getByRole("button", { name: "mleko, 0,5 l", exact: true })).toBeVisible();
  });

  await test.step("Telefon 360 px: bez poziomego przewijania, pasek zapisu na dole", async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(reviewUrl);
    await quantity(page, "ser żółty").fill("90");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const bar = await saveButton(page).boundingBox();
    expect(bar!.y + bar!.height).toBeGreaterThan(700);
    await saveButton(page).click();
    await expect(review(page).getByRole("status")).toHaveText("Zapisano przegląd: 1 zmianę.");
  });
});
