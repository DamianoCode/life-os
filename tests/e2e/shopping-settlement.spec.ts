import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { openExpenseSheet } from "./expense-sheet";
import { mailLink } from "./mailpit";
import { fillSignupEmail, invitationPage } from "./signup";
import { allSent } from "./shopping-list";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";

async function signup(page: Page, name: string, email = `settle-${randomUUID()}@example.test`) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await fillSignupEmail(page, email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await signup(page, "Iga testowa");
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom rozliczeń");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

const listUrl = (householdId: string) => `/zakupy?dom=${encodeURIComponent(householdId)}`;
const expensesUrl = (householdId: string) => `/budzet?dom=${encodeURIComponent(householdId)}&widok=wydatki`;
const bar = (page: Page) => page.getByRole("region", { name: "Kupione bez wydatku" });
const row = (page: Page, name: string) => page.locator(".shopping-row").filter({ has: page.locator(".shopping-row-name").getByText(name, { exact: true }) });

/** Adds the items to the open list and ticks them off. */
async function buy(page: Page, items: string[]) {
  const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
  for (const item of items) {
    await quickAdd.fill(item);
    await quickAdd.press("Enter");
    await page.getByRole("button", { name: item, exact: true }).click();
    // Bought: folded into "Kupione".
    await expect(page.getByRole("button", { name: item, exact: true })).toBeHidden();
  }
  await allSent(page);
}

const openSettleSheet = (page: Page) => openExpenseSheet(bar(page).locator("summary").filter({ hasText: "Zapisz wydatek" }));

test("część kupionych w jednym wydatku, reszta w drugim, odhaczenie z powrotem zdejmuje rozliczenie", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["mleko", "chleb", "jajka"]);
  await expect(bar(page)).toContainText("3 kupione bez wydatku");

  await test.step("Dwie z trzech pozycji w wydatku z Biedronki", async () => {
    const form = await openSettleSheet(page);
    await expect(form.getByRole("heading", { name: "Wydatek za zakupy" })).toBeVisible();
    for (const name of ["mleko", "chleb", "jajka"]) await expect(form.getByRole("checkbox", { name })).toBeChecked();
    await form.getByRole("checkbox", { name: "jajka" }).uncheck();
    await form.getByLabel("Opis wydatku").fill("Biedronka");
    await form.getByLabel("Kwota w PLN").fill("45,20");
    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
    // The sheet stays with what is left, all ticked again, and a clean form.
    await expect(form.getByRole("checkbox")).toHaveCount(1);
    await expect(form.getByRole("checkbox", { name: "jajka" })).toBeChecked();
    await expect(form.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
    await form.getByRole("button", { name: "Zamknij", exact: true }).click();
    await expect(bar(page)).toContainText("1 kupiona bez wydatku");
  });

  await test.step("Kupione pokazują wydatek, także po odświeżeniu", async () => {
    await page.reload();
    await expect(bar(page)).toContainText("1 kupiona bez wydatku");
    await page.getByRole("heading", { name: "Kupione (3)" }).click();
    await expect(row(page, "mleko")).toContainText(/Biedronka · zakup 45,20\s*zł/);
    await expect(row(page, "chleb")).toContainText(/Biedronka · zakup 45,20\s*zł/);
    await expect(row(page, "jajka")).not.toContainText("Biedronka");
    await expect(page.getByRole("button", { name: /^mleko, wydatek: Biedronka/ })).toBeVisible();
  });

  await test.step("Drugi wydatek dla reszty", async () => {
    const form = await openSettleSheet(page);
    await form.getByLabel("Opis wydatku").fill("Piekarnia");
    await form.getByLabel("Kwota w PLN").fill("7,50");
    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
    await expect(form.getByText("Wszystkie kupione pozycje mają już wydatek.")).toBeVisible();
    await form.getByRole("button", { name: "Zamknij", exact: true }).click();
    await expect(bar(page)).toHaveCount(0);
    await expect(row(page, "jajka")).toContainText(/Piekarnia · zakup 7,50\s*zł/);
  });

  await test.step("Odhaczenie z powrotem zdejmuje rozliczenie, a wydatek zostaje w budżecie", async () => {
    await page.getByRole("button", { name: /^mleko/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Wydatek „Biedronka” zostaje w budżecie. Pozycja wróci do rozliczenia." }))
      .toBeVisible();
    await expect(page.getByRole("region", { name: "Nabiał" }).getByRole("button", { name: "mleko", exact: true })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole("button", { name: "mleko", exact: true }).click();
    await expect(bar(page)).toContainText("1 kupiona bez wydatku");
    await expect(row(page, "mleko")).not.toContainText("Biedronka");
    await page.reload();
    await expect(bar(page)).toContainText("1 kupiona bez wydatku");
    await page.getByRole("heading", { name: "Kupione (3)" }).click();
    await expect(row(page, "mleko")).not.toContainText("Biedronka");
    await expect(row(page, "chleb")).toContainText("Biedronka");

    await page.goto(expensesUrl(householdId));
    await expect(page.locator(".expense-row").filter({ hasText: "Biedronka" })).toContainText("45,20");
    await expect(page.locator(".expense-row").filter({ hasText: "Piekarnia" })).toContainText("7,50");
  });

  await test.step("Anulowany w Budżecie wydatek przestaje rozliczać pozycje", async () => {
    const history = page.getByRole("region", { name: "Wydatki miesiąca", includeHidden: true });
    const expense = history.locator("li", { has: page.getByText("Piekarnia", { exact: true }) });
    await expense.getByText("Piekarnia", { exact: true }).click();
    await expense.getByText("Anuluj błędny wpis", { exact: true }).click();
    const cancel = expense.getByRole("form", { name: "Anulowanie wpisu: Piekarnia" });
    await cancel.getByLabel("Powód anulowania").fill("Zła kwota");
    await cancel.getByRole("button", { name: "Potwierdź anulowanie" }).click();
    await expect(expense.getByRole("status")).toHaveText("Anulowano błędny wpis.");

    await page.goto(listUrl(householdId));
    await expect(bar(page)).toContainText("2 kupione bez wydatku");
    await page.getByRole("heading", { name: "Kupione (3)" }).click();
    await expect(row(page, "jajka")).toContainText("Piekarnia · wydatek anulowany");
    const form = await openSettleSheet(page);
    await expect(form.getByRole("checkbox", { name: "jajka" })).toBeChecked();
    await form.getByRole("checkbox", { name: "mleko" }).uncheck();
    await form.getByLabel("Opis wydatku").fill("Piekarnia poprawnie");
    await form.getByLabel("Kwota w PLN").fill("8,50");
    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
    await form.getByRole("button", { name: "Zamknij", exact: true }).click();
    await expect(row(page, "jajka")).toContainText(/Piekarnia poprawnie · zakup 8,50\s*zł/);
  });
});

test("czyszczenie kupionych bez wydatku ostrzega i prowadzi do zapisu wydatku", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["masło", "ser"]);

  let form = await openSettleSheet(page);
  await form.getByRole("checkbox", { name: "ser" }).uncheck();
  await form.getByLabel("Kwota w PLN").fill("9,99");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();

  await page.getByRole("heading", { name: "Kupione (2)" }).click();
  await page.getByText("Wyczyść kupione", { exact: true }).click();
  const confirm = page.getByRole("form", { name: "Potwierdź czyszczenie kupionych" });
  await expect(confirm).toContainText("wszystko, co kupione (2 pozycje)");
  await expect(confirm).toContainText("1 z nich bez wydatku. Wyczyszczenie nie zapisze wydatku.");

  // "Najpierw zapisz wydatek" opens the sheet with what has no expense yet.
  const settleFirst = confirm.getByRole("button", { name: "Najpierw zapisz wydatek" });
  await settleFirst.click();
  form = page.getByRole("form", { name: "Dodaj wydatek" });
  await expect(form.getByLabel("Kwota w PLN")).toBeFocused();
  await expect(form.getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByRole("checkbox", { name: "ser" })).toBeChecked();
  // Nothing ticked, nothing to save.
  await form.getByRole("checkbox", { name: "ser" }).uncheck();
  await expect(form.getByText("Zaznacz co najmniej jedną pozycję, której dotyczy wydatek.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(bar(page).locator("summary")).toBeFocused();

  // Clearing is still possible, and saves no expense.
  await page.getByText("Wyczyść kupione", { exact: true }).click();
  await confirm.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 2 pozycje." })).toBeFocused();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Lista jest pusta" })).toBeVisible();
  await page.goto(expensesUrl(householdId));
  await expect(page.locator(".expense-row").filter({ hasText: "Zakupy spożywcze" })).toHaveCount(1);
});

test("pozycja usunięta przez kogoś w trakcie: zapis nic nie zapisuje i mówi dlaczego", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["mleko", "chleb", "jajka"]);
  const form = await openSettleSheet(page);
  await form.getByRole("checkbox", { name: "jajka" }).uncheck();
  await form.getByLabel("Opis wydatku").fill("Sklep w trakcie");
  await form.getByLabel("Kwota w PLN").fill("12,00");

  // Someone else (here: another tab) deletes one of the bought items while the sheet is open.
  const other = await page.context().newPage();
  await other.goto(listUrl(householdId));
  await other.getByRole("heading", { name: "Kupione (3)" }).click();
  await other.getByRole("button", { name: "Edytuj: chleb" }).click();
  await other.getByRole("button", { name: "Usuń z listy" }).click();
  await expect(other.getByRole("heading", { name: "Kupione (2)" })).toBeVisible();
  await other.close();

  await expect(form.getByRole("checkbox", { name: "chleb" })).toBeChecked();
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Lista zmieniła się w międzyczasie: z listy zniknęła 1 pozycja. Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.",
  );
  // The sheet now shows the list as it is; the draft and what was left out stay.
  await expect(form.getByRole("checkbox")).toHaveCount(2);
  await expect(form.getByRole("checkbox", { name: "mleko" })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: "jajka" })).not.toBeChecked();
  await expect(form.getByLabel("Kwota w PLN")).toHaveValue("12,00");
  // React resets the form after the refused save; the payer and the category must still be what the form shows.
  await expect(form.getByLabel("Płatnik")).toHaveValue(/.+/);
  await expect(form.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");

  await page.goto(expensesUrl(householdId));
  await expect(page.locator(".expense-row").filter({ hasText: "Sklep w trakcie" })).toHaveCount(1);
});

test("konflikt, gdy zniknie jedyna zaznaczona pozycja: nic nie zaznacza się samo", async ({ page }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["mleko", "jajka"]);
  const form = await openSettleSheet(page);
  // Eggs come from another shop: only the milk goes into this expense.
  await form.getByRole("checkbox", { name: "jajka" }).uncheck();
  await form.getByLabel("Kwota w PLN").fill("4,20");

  const other = await page.context().newPage();
  await other.goto(listUrl(householdId));
  await other.getByRole("heading", { name: "Kupione (2)" }).click();
  await other.getByRole("button", { name: "Edytuj: mleko" }).click();
  await other.getByRole("button", { name: "Usuń z listy" }).click();
  await expect(other.getByRole("heading", { name: "Kupione (1)" })).toBeVisible();
  await other.close();

  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("alert")).toContainText("z listy zniknęła 1 pozycja");
  // The milk's amount must not go to the eggs.
  await expect(form.getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByRole("checkbox", { name: "jajka" })).not.toBeChecked();
  await expect(form.getByText("Zaznacz co najmniej jedną pozycję, której dotyczy wydatek.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Zapisz wydatek" })).toBeDisabled();
  await page.goto(expensesUrl(householdId));
  await expect(page.locator(".expense-row")).toHaveCount(0);
});

test("potwierdzenie czyszczenia po zmianie kupionych nic nie usuwa i pokazuje nowy stan", async ({ page, browser }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["mleko"]);
  const form = await openSettleSheet(page);
  await form.getByLabel("Kwota w PLN").fill("4,20");
  await form.getByRole("button", { name: "Zapisz wydatek" }).click();
  await expect(form.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 1 pozycję.");
  await form.getByRole("button", { name: "Zamknij", exact: true }).click();
  await page.getByLabel("Dodaj do listy", { exact: true }).fill("chleb");
  await page.getByLabel("Dodaj do listy", { exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "chleb", exact: true })).toBeVisible();
  await allSent(page);

  await page.getByRole("heading", { name: "Kupione (1)" }).click();
  await page.getByText("Wyczyść kupione", { exact: true }).click();
  const confirm = page.getByRole("form", { name: "Potwierdź czyszczenie kupionych" });
  await expect(confirm).toContainText("(1 pozycja)");
  await expect(confirm).not.toContainText("bez wydatku");

  // Someone ticks the bread off before the confirmation is sent. On another device: tabs of one browser tell each
  // other about ticks, so this confirmation would already show it.
  const otherDevice = await browser.newContext({ storageState: { cookies: await page.context().cookies(), origins: [] } });
  const other = await otherDevice.newPage();
  await other.goto(listUrl(householdId));
  await other.getByRole("button", { name: "chleb", exact: true }).click();
  // The tick shows at once; reload until it is saved.
  await expect(async () => {
    await other.reload();
    await expect(other.getByRole("heading", { name: "Kupione (2)" })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await otherDevice.close();

  await confirm.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(confirm.getByRole("alert")).toHaveText("Kupione zmieniły się w międzyczasie, więc nic nie usunięto. Sprawdź listę i potwierdź jeszcze raz.");
  await expect(confirm).toContainText("(2 pozycje)");
  await expect(confirm).toContainText("1 z nich bez wydatku.");
  await confirm.getByRole("button", { name: "Tak, wyczyść" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 2 pozycje." })).toBeFocused();
});

test("bez JavaScriptu odmowa zapisu jest widoczna nad listą, także gdy pasek zniknie", async ({ page, browser }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["herbata"]);
  const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  try {
    const plain = await noScript.newPage();
    await plain.goto(listUrl(householdId));
    await bar(plain).locator("summary").click();
    const form = plain.getByRole("form", { name: "Dodaj wydatek" });
    await form.getByLabel("Kwota w PLN").fill("6,40");

    // Meanwhile the only bought item is removed in another tab.
    await page.getByRole("heading", { name: "Kupione (1)" }).click();
    await page.getByRole("button", { name: "Edytuj: herbata" }).click();
    await page.getByRole("button", { name: "Usuń z listy" }).click();
    await expect(page.getByRole("heading", { name: "Lista jest pusta" })).toBeVisible();

    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(plain.getByRole("alert").filter({ hasText: "Wydatku nie zapisano." })).toContainText("z listy zniknęła 1 pozycja");
    await expect(bar(plain)).toHaveCount(0);
  } finally {
    await noScript.close();
  }
});

test("bez JavaScriptu pasek i arkusz też zapisują wydatek", async ({ page, browser }) => {
  const householdId = await signUpWithHousehold(page);
  await page.goto(listUrl(householdId));
  await buy(page, ["kawa"]);
  const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  try {
    const plain = await noScript.newPage();
    await plain.goto(listUrl(householdId));
    await expect(bar(plain)).toContainText("1 kupiona bez wydatku");
    await bar(plain).locator("summary").click();
    const form = plain.getByRole("form", { name: "Dodaj wydatek" });
    await expect(form.getByRole("checkbox", { name: "kawa" })).toBeChecked();
    await form.getByLabel("Kwota w PLN").fill("19,90");
    // Safari drops a form still being sent when another page is opened.
    const saved = plain.waitForResponse((response) => response.request().method() === "POST");
    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await saved;
    await plain.goto(listUrl(householdId));
    await expect(bar(plain)).toHaveCount(0);
    await expect(row(plain, "kawa")).toContainText(/Zakupy spożywcze · zakup 19,90\s*zł/);
  } finally {
    await noScript.close();
  }
});

test("bez dostępu do budżetu gospodarstwa zapis jest odrzucony, a pasek znika", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const householdId = await signUpWithHousehold(page);
  const memberEmail = `settle-member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, invitationSubject);
    await member.goto(invitation.url);
    await signup(member, "Olek testowy", memberEmail);
    await expect(member).toHaveURL(invitationPage(invitation.url));
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).not.toHaveURL(/zaproszenie/);

    await member.goto(listUrl(householdId));
    await buy(member, ["herbata"]);
    const form = await openSettleSheet(member);
    await form.getByLabel("Kwota w PLN").fill("6,40");

    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByRole("button", { name: "Usuń domownika — Olek testowy" }).click();
    await expect(page.getByText("Olek testowy")).toHaveCount(0);

    await form.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(form.getByRole("alert")).toHaveText("To gospodarstwo jest już niedostępne.");
    await member.reload();
    await expect(member.getByText("To gospodarstwo jest niedostępne.")).toBeVisible();
    await expect(bar(member)).toHaveCount(0);

    // The owner's list: the item stays bought and without an expense, and the budget has none.
    await page.goto(listUrl(householdId));
    await expect(bar(page)).toContainText("1 kupiona bez wydatku");
    await page.goto(expensesUrl(householdId));
    await expect(page.locator(".expense-row")).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});
