import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openExpenseSheet } from "./expense-sheet";
import { mailLink } from "./mailpit";
import { add, boughtHeading, expectOnServer, item, line, listReadAgain, listUrl, notices, openList, signup, tick } from "./shopping-list";
import { invitationPage } from "./signup";

const changesUrl = "**/zakupy/zmiany";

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
    const reason = "Potrzebne jest połączenie: najpierw muszą się wysłać zmiany z listy.";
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

test("edycja bez sieci mówi o błędzie i zostawia wpisany tekst", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko"]);
  await context.setOffline(true);
  const error = "Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.";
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
  await expect(page).toHaveURL(listUrl(householdId));
});

test("dopisane bez sieci jest od razu na liście, da się odhaczyć, cofnąć i usunąć, a kolejność przetrwa wysłanie", async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { householdId } = await openList(page, ["mleko 1 l"]);
  await context.setOffline(true);
  await add(page, "ser żółty 20 dag");
  const cheese = page.getByRole("region", { name: "Nabiał" }).getByRole("button", { name: /^ser żółty, 200/ });
  await expect(cheese).toBeVisible();
  await expect(cheese).toHaveAccessibleDescription("czeka na wysłanie");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");

  await test.step("Suma z pozycją z listy, a dopisane po odhaczeniu to nowa pozycja", async () => {
    await add(page, "Mleko 2 l");
    await item(page, "mleko, 3 l").click();
    await expect(boughtHeading(page, 1)).toBeVisible();
    await add(page, "mleko 1 l");
    await expect(item(page, "mleko, 1 l")).toBeVisible();
  });

  await test.step("Usunięcie i cofnięcie przed wysłaniem", async () => {
    await add(page, "chleb");
    await page.getByRole("button", { name: "Edytuj: chleb" }).click();
    await expect(page.getByText("Pozycja czeka na wysłanie.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole("button", { name: "Usuń z listy" }).click();
    await expect(item(page, "chleb")).toHaveCount(0);
    await cheese.click();
    await expect(boughtHeading(page, 2)).toBeVisible();
    await boughtHeading(page, 2).click();
    await page.getByRole("button", { name: /^ser żółty, 200/ }).click();
    await expect(cheese).toBeVisible();
  });

  await context.setOffline(false);
  await expect(line(page).getByRole("status")).toHaveText("Zapisano");
  await expect(page.locator(".shopping-row-waiting")).toHaveCount(0);
  await expectOnServer(context, householdId, 1);
  await page.reload();
  await expect(item(page, "mleko, 1 l")).toBeVisible();
  await expect(cheese).toBeVisible();
  await boughtHeading(page, 1).click();
  await expect(item(page, "mleko, 3 l")).toBeVisible();
  await expect(item(page, "chleb")).toHaveCount(0);
});

test("utracona odpowiedź po dopisaniu nie dodaje drugi raz, a cofnięcie zdejmuje dopisane", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko 1 l"]);
  const loseAnswers = () => page.route(changesUrl, async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await loseAnswers();
  await add(page, "mleko 2 l");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  await page.unrouteAll({ behavior: "wait" });
  const resent = page.waitForRequest(changesUrl);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect((await resent).postDataJSON().changes[0]).toMatchObject({ kind: "add", resent: true });
  await expect(line(page).getByRole("status")).toHaveText("Zapisano");
  await expect(item(page, "mleko, 3 l")).toBeVisible();

  await loseAnswers();
  await add(page, "chleb 1");
  await expect(line(page).getByRole("status")).toHaveText("Bez połączenia · 1 zmiana czeka");
  await page.getByRole("button", { name: "Edytuj: chleb" }).click();
  await page.getByRole("group", { name: "Czeka na wysłanie: chleb" }).getByRole("button", { name: "Usuń z listy" }).click();
  await expect(item(page, "chleb, 1")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  const read = listReadAgain(page);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(line(page).getByRole("status")).toHaveText("Zapisano");
  await read;
  await page.goto(listUrl(householdId));
  await expect(item(page, "mleko, 3 l")).toBeVisible();
  await expect(item(page, "chleb, 1")).toHaveCount(0);
});

test("szybkie dopisywanie na Pulpicie bez sieci mówi o błędzie i zostawia tekst", async ({ page, context }) => {
  const { householdId } = await openList(page, ["mleko"]);
  await page.goto(`/?dom=${householdId}`);
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  await context.setOffline(true);
  await quickAdd.fill("ser żółty 20 dag");
  await quickAdd.press("Enter");
  await expect(page.getByRole("form", { name: "Dodaj do listy zakupów" }).getByRole("alert")).toHaveText(/Nie udało się połączyć z serwerem/);
  await expect(quickAdd).toHaveValue("ser żółty 20 dag");
  await context.setOffline(false);
  await quickAdd.press("Enter");
  await expect(page.locator(".pulpit-shopping").getByText("ser żółty")).toBeVisible();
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
  await expect(line(page).getByRole("status")).toHaveText(/^Bez połączenia · lista z \d\d:\d\d$/);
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

  // Someone puts it back on the list before the phone asks again: that choice must win.
  const plainContext = await context.browser()!.newContext({ storageState: { cookies: await context.cookies(), origins: [] }, javaScriptEnabled: false });
  const plain = await plainContext.newPage();
  await plain.goto(listUrl(householdId));
  await boughtHeading(plain, 1).click();
  await item(plain, "mleko").click();
  await expect(plain.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0);
  await plainContext.close();

  await page.unrouteAll({ behavior: "wait" });
  const retry = page.waitForRequest(changesUrl);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect((await retry).postDataJSON().changes[0]).toMatchObject({ resent: true });
  expect(sent[0].resent).toBeUndefined();
  await expect(item(page, "mleko")).toBeVisible();
  await expect(notices(page)).toHaveAttribute("data-empty", "true");
  await expectOnServer(context, householdId, 0);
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
