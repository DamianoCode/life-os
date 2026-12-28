import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { openExpenseSheet } from "./expense-sheet";
import { mailLink } from "./mailpit";
import { fillSignupEmail, invitationPage } from "./signup";

const changesUrl = "**/zakupy/zmiany";
const listUrl = (householdId: string) => `/zakupy?dom=${encodeURIComponent(householdId)}`;

async function signup(page: Page, name: string, email: string, password: string = randomUUID()) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await fillSignupEmail(page, email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

/** A new account with a household and these items on its open list. */
async function openList(page: Page, items: string[]) {
  const email = `offline-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", email, password);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom bez zasięgu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  await page.goto(listUrl(householdId));
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const name of items) {
    await quickAdd.fill(name);
    await quickAdd.press("Enter");
    await expect(item(page, name)).toBeVisible();
  }
  // A focused field pauses the auto-refresh.
  await quickAdd.blur();
  return { householdId, email, password };
}

const item = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const line = (page: Page) => page.locator(".shopping-sync-line");
const notices = (page: Page) => page.locator(".shopping-sync-notices");
const boughtHeading = (page: Page, count: number) => page.getByRole("heading", { name: `Kupione (${count})` });

async function tick(page: Page, name: string) {
  await item(page, name).click();
  await expect(item(page, name)).toBeHidden();
}

/** The server's list, read by a page that has no queue of its own. */
async function expectOnServer(context: BrowserContext, householdId: string, bought: number) {
  const fresh = await context.browser()!.newContext({ storageState: { cookies: await context.cookies(), origins: [] }, javaScriptEnabled: false });
  try {
    const page = await fresh.newPage();
    await expect(async () => {
      await page.goto(listUrl(householdId));
      if (bought === 0) await expect(page.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0, { timeout: 500 });
      else await expect(boughtHeading(page, bought)).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
  } finally {
    await fresh.close();
  }
}

test("odhaczenia bez sieci zostają, blokują zapisy na serwerze i wysyłają się po powrocie", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 780 });
  const { householdId } = await openList(page, ["mleko", "chleb", "jajka", "masło"]);
  await tick(page, "masło");
  await expect(line(page)).toHaveAttribute("data-empty", "true");
  await expectOnServer(context, householdId, 1);

  await context.setOffline(true);
  // In the document, not on the screen: a shorter list may scroll the page a little by itself.
  const breadTop = () => page.getByRole("region", { name: "Pieczywo" }).evaluate((region) => region.getBoundingClientRect().top + window.scrollY);
  const before = await breadTop();
  await tick(page, "mleko");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  expect(await breadTop()).toBe(before);
  await tick(page, "jajka");
  await tick(page, "chleb");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 3 zmiany czekają");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await test.step("Cofnięcie bez sieci odejmuje zmianę z kolejki", async () => {
    await boughtHeading(page, 4).click();
    await item(page, "chleb").click();
    await expect(boughtHeading(page, 3)).toBeVisible();
    await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 2 zmiany czekają");
  });

  await test.step("Wydatek, zapasy i czyszczenie mówią, że potrzebne jest połączenie", async () => {
    const reason = "Potrzebne jest połączenie: najpierw muszą się wysłać odhaczenia z listy.";
    const expense = await openExpenseSheet(page.locator("#shopping-settle summary").filter({ hasText: "Zapisz wydatek" }));
    await expect(expense.getByText(reason)).toBeVisible();
    await expect(expense.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
    await expense.getByRole("button", { name: "Zamknij", exact: true }).click();

    await page.getByText("Przenieś do zapasów", { exact: true }).first().click();
    const transfer = page.getByRole("form", { name: "Przenieś do zapasów" });
    await expect(transfer.getByText(reason)).toBeVisible();
    await expect(transfer.getByRole("button", { name: /^Przenieś 3/ })).toBeDisabled();
    await transfer.getByRole("button", { name: "Zamknij" }).click();

    await page.getByText("Wyczyść kupione", { exact: true }).click();
    const clear = page.getByRole("form", { name: "Potwierdź czyszczenie kupionych" });
    await expect(clear.getByText(reason)).toBeVisible();
    await expect(clear.getByRole("button", { name: "Tak, wyczyść" })).toBeDisabled();
    await clear.getByRole("button", { name: "Anuluj" }).click();
  });

  await test.step("Samoczynne odświeżanie bez sieci nie wyrzuca z listy", async () => {
    // Longer than one round of the 15 s auto-refresh.
    await page.waitForTimeout(17_000);
    await expect(boughtHeading(page, 3)).toBeVisible();
    await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 2 zmiany czekają");
  });

  await context.setOffline(false);
  await expect(line(page).getByRole("status")).toHaveText("Zapisano");
  await expect(line(page)).toHaveAttribute("data-empty", "true");
  await expectOnServer(context, householdId, 3);
  await page.reload();
  await expect(boughtHeading(page, 3)).toBeVisible();
  // Everything that waited for the connection works again.
  await boughtHeading(page, 3).click();
  await page.getByText("Wyczyść kupione", { exact: true }).click();
  await page.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 3 pozycje." })).toBeVisible();
});

test("dopisywanie i edycja bez sieci mówią o błędzie i zostawiają wpisany tekst", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko"]);
  await context.setOffline(true);
  const error = "Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.";
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  await quickAdd.fill("ser żółty 20 dag");
  await quickAdd.press("Enter");
  await expect(page.getByRole("form", { name: "Dodaj do listy zakupów" }).getByRole("alert")).toHaveText(error);
  await expect(quickAdd).toHaveValue("ser żółty 20 dag");

  await page.getByRole("button", { name: "Edytuj: mleko" }).click();
  const editor = page.getByRole("form", { name: "Edytuj pozycję mleko" });
  await editor.getByLabel("Nazwa").fill("mleko owsiane");
  await editor.getByLabel("Ilość").fill("2");
  await editor.getByLabel("Jednostka").selectOption("l");
  await editor.getByRole("button", { name: "Zapisz" }).click();
  await expect(editor.getByRole("alert")).toHaveText(error);
  await expect(editor.getByLabel("Nazwa")).toHaveValue("mleko owsiane");
  await expect(editor.getByLabel("Ilość")).toHaveValue("2");
  await expect(editor.getByLabel("Jednostka")).toHaveValue("l");
  await page.getByRole("button", { name: "Usuń z listy" }).click();
  await expect(page.locator(".shopping-delete").getByRole("alert")).toHaveText(error);

  await context.setOffline(false);
  await editor.getByRole("button", { name: "Zapisz" }).click();
  await expect(item(page, "mleko owsiane, 2 l")).toBeVisible();
  await quickAdd.press("Enter");
  await expect(page.getByRole("button", { name: /^ser żółty, 200/ })).toBeVisible();
  await expect(page).toHaveURL(listUrl(householdId));
});

test("czyszczenie bez sieci przy pustej kolejce mówi o błędzie i działa po powrocie", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  await tick(page, "mleko");
  await expectOnServer(context, householdId, 1);
  await boughtHeading(page, 1).click();
  await context.setOffline(true);
  await page.getByText("Przenieś do zapasów", { exact: true }).first().click();
  const transfer = page.getByRole("form", { name: "Przenieś do zapasów" });
  await transfer.getByLabel("Ilość: mleko").fill("3");
  await transfer.getByLabel("Jednostka: mleko").selectOption("l");
  await transfer.getByLabel("Miejsce: mleko").selectOption("zamrazarka");
  await transfer.getByRole("button", { name: "Przenieś 1 pozycję" }).click();
  await expect(transfer.getByRole("alert")).toHaveText(/Nie udało się połączyć z serwerem/);
  await expect(transfer.getByLabel("Ilość: mleko")).toHaveValue("3");
  await expect(transfer.getByLabel("Jednostka: mleko")).toHaveValue("l");
  await expect(transfer.getByLabel("Miejsce: mleko")).toHaveValue("zamrazarka");
  await transfer.getByRole("button", { name: "Zamknij" }).click();
  await page.getByText("Wyczyść kupione", { exact: true }).click();
  await page.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(page.locator(".shopping-board > .form-error").last()).toHaveText(/Nie udało się połączyć z serwerem/);
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · lista może być nieaktualna");
  await context.setOffline(false);
  await expect(line(page)).toHaveAttribute("data-empty", "true");
  await page.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 1 pozycję." })).toBeVisible();
});

test("kolejka przeżywa zamknięcie karty i wysyła się przy następnym otwarciu", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  await context.setOffline(true);
  await tick(page, "mleko");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  await page.close();
  await context.setOffline(false);
  await expectOnServer(context, householdId, 0);
  const next = await context.newPage();
  await next.goto(listUrl(householdId));
  await expect(boughtHeading(next, 1)).toBeVisible();
  await expect(line(next).getByRole("status")).toHaveText("Zapisano");
  await expectOnServer(context, householdId, 1);
});

test("utracona odpowiedź po zapisie nie zmienia listy drugi raz", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  const sent: { resent?: boolean }[] = [];
  // The server saves; the phone never hears about it.
  await page.route(changesUrl, async (route) => {
    sent.push(route.request().postDataJSON().changes[0]);
    await route.fetch();
    await route.abort("connectionreset");
  });
  await tick(page, "mleko");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  await expectOnServer(context, householdId, 1);

  // Someone puts it back on the list before the phone asks again: that choice must win, and be said aloud.
  const plainContext = await context.browser()!.newContext({ storageState: { cookies: await context.cookies(), origins: [] }, javaScriptEnabled: false });
  const plain = await plainContext.newPage();
  await plain.goto(listUrl(householdId));
  await boughtHeading(plain, 1).click();
  await item(plain, "mleko").click();
  await expect(plain.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0);
  await plainContext.close();

  await page.unroute(changesUrl);
  const retry = page.waitForRequest(changesUrl);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect((await retry).postDataJSON().changes[0]).toMatchObject({ resent: true });
  expect(sent[0].resent).toBeUndefined();
  await expect(notices(page).getByRole("status")).toContainText("„mleko”: ktoś zmienił tę pozycję w tym czasie.");
  await expect(item(page, "mleko")).toBeVisible();
  await expectOnServer(context, householdId, 0);
  await notices(page).getByRole("button", { name: "Rozumiem" }).click();
  await expect(notices(page)).toHaveAttribute("data-empty", "true");
});

test("wygasła sesja zachowuje kolejkę, a po zalogowaniu wysyła ją to samo konto", async ({ page, context }) => {
  const { householdId, email, password } = await openList(page, ["mleko", "chleb"]);
  await context.clearCookies();
  await tick(page, "mleko");
  await expect(line(page).getByRole("status")).toHaveText("Sesja wygasła · 1 zmiana czeka");
  await line(page).getByRole("link", { name: "Zaloguj się" }).click();
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page).toHaveURL(listUrl(householdId));
  await expect(boughtHeading(page, 1)).toBeVisible();
  await expect(line(page).getByRole("status")).toHaveText("Zapisano");
  await expectOnServer(context, householdId, 1);
});

test("wylogowanie ostrzega o niewysłanych zmianach i je usuwa", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  await page.route(changesUrl, (route) => route.abort("connectionreset"));
  await tick(page, "mleko");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  const account = page.locator(".shell-sidebar .shell-account");
  await account.getByRole("button", { name: "Wyloguj" }).click();
  await expect(account.getByRole("alert")).toContainText("1 zmiana czeka");
  await account.getByRole("button", { name: "Zostań" }).click();
  await expect(boughtHeading(page, 1)).toBeVisible();
  await account.getByRole("button", { name: "Wyloguj" }).click();
  await account.getByRole("button", { name: "Wyloguj i usuń" }).click();
  await expect(page).toHaveURL(/\/logowanie$/);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(householdId).toBeTruthy();
  expect((await context.cookies()).filter(({ name }) => name.includes("session_token"))).toEqual([]);
});

test("odhaczanie działa bez JavaScriptu", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko", "chleb"]);
  const plainContext = await context.browser()!.newContext({ storageState: await context.storageState(), javaScriptEnabled: false });
  try {
    const plain = await plainContext.newPage();
    await plain.goto(listUrl(householdId));
    await item(plain, "mleko").click();
    await expect(boughtHeading(plain, 1)).toBeVisible();
    await boughtHeading(plain, 1).click();
    await item(plain, "mleko").click();
    await expect(plain.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0);
  } finally {
    await plainContext.close();
  }
});

test("dwie osoby: konflikty po powrocie sieci mają nazwy pozycji", async ({ page, context, browser, request }) => {
  test.setTimeout(120_000);
  const { householdId } = await openList(page, ["mleko", "chleb", "jajka", "masło"]);
  await tick(page, "masło");
  await expectOnServer(context, householdId, 1);
  const memberEmail = `offline-member-${randomUUID()}@example.test`;
  await page.goto(`/gospodarstwo?dom=${householdId}`);
  await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
  await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
  const invitation = await mailLink(request, memberEmail, "Life OS — zaproszenie do gospodarstwa");
  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    await member.goto(invitation.url);
    await signup(member, "Olek testowy", memberEmail);
    await expect(member).toHaveURL(invitationPage(invitation.url));
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).not.toHaveURL(/zaproszenie/);

    await page.goto(listUrl(householdId));
    await boughtHeading(page, 1).click();
    await context.setOffline(true);
    // "Kupione" is open here, so ticked rows stay in view.
    await item(page, "mleko").click();
    await item(page, "chleb").click();
    await item(page, "jajka").click();
    await item(page, "masło").click();
    await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 4 zmiany czekają");

    await member.goto(listUrl(householdId));
    await member.getByRole("button", { name: "Edytuj: mleko" }).click();
    await member.getByLabel("Nazwa").fill("jogurt");
    await member.getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect(item(member, "jogurt")).toBeVisible();
    await member.getByRole("button", { name: "Edytuj: chleb" }).click();
    await member.getByRole("button", { name: "Usuń z listy" }).click();
    await expect(item(member, "chleb")).toHaveCount(0);
    const expense = await openExpenseSheet(member.locator("#shopping-settle summary").filter({ hasText: "Zapisz wydatek" }));
    await expense.getByLabel("Kwota w PLN").fill("8,00");
    await expense.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(expense.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
    await expense.getByRole("button", { name: "Zamknij", exact: true }).click();

    await context.setOffline(false);
    const told = notices(page).getByRole("status");
    await expect(told).toContainText("„mleko” to teraz „jogurt”. Sprawdź, czy jest kupione.");
    await expect(told).toContainText("„chleb”: ktoś usunął tę pozycję z listy.");
    await expect(told).toContainText("„masło”: ktoś zapisał już wydatek, więc zostaje w kupionych.");
    await expect(told).not.toContainText("jajka");
    await expect(item(page, "jogurt")).toBeVisible();
    // Eggs were saved, butter stayed bought with its expense.
    await expect(boughtHeading(page, 2)).toBeVisible();
    await expect(page.locator(".shopping-row").filter({ hasText: "masło" })).toContainText("Zakupy spożywcze");
    await expect(boughtHeading(member, 2)).toBeVisible({ timeout: 25_000 });
  } finally {
    await memberContext.close();
  }
});
