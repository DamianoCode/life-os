import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mailpit";
import { openExpenseSheet } from "./expense-sheet";

const invitationSubject = "Life OS — zaproszenie do gospodarstwa";
const verificationSubject = "Life OS — potwierdź adres e-mail";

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

const aisle = (page: Page, name: string) => page.getByRole("region", { name });
const item = (page: Page, name: RegExp) => page.locator(".shopping-row").filter({ has: page.getByRole("button", { name }) });

test("zakupy: składniki z przepisu, scalanie, działy, drugi domownik, wydatek i czyszczenie", async ({ page, browser, request }) => {
  test.setTimeout(150_000);
  const ownerEmail = `shopping-${randomUUID()}@example.test`;
  const memberEmail = `shopping-member-${randomUUID()}@example.test`;

  await page.goto("/logowanie");
  await signup(page, "Iga testowa", ownerEmail);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();

  await test.step("Bez gospodarstwa lista tylko zaprasza do jego utworzenia", async () => {
    await page.locator(".shell-sidebar").getByRole("link", { name: "Zakupy" }).click();
    await expect(page).toHaveURL("/zakupy");
    await expect(page.getByRole("heading", { name: "Lista zakupów jest wspólna dla gospodarstwa" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Utwórz gospodarstwo" })).toHaveAttribute("href", "/gospodarstwo");
    await expect(page.getByLabel("Dodaj do listy", { exact: true })).toHaveCount(0);
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom zakupowy");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;
  const listUrl = `/zakupy?dom=${householdId}`;

  let recipeUrl = "";
  await test.step("Przepis z dynią, oliwą w domu i bulionem", async () => {
    await page.goto(`/przepisy/nowy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Zupa dyniowa");
    await form.getByLabel("Porcje").fill("4");
    await form.getByLabel("Lista składników").fill("1 kg dyni\n2 łyżki oliwy\n500 ml bulionu");
    await form.getByRole("button", { name: "Rozpoznaj i dodaj" }).click();
    await form.getByLabel("zwykle w domu (oliwy)").check();
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page).toHaveURL(/\/przepisy\/[0-9a-f-]{36}/);
    recipeUrl = new URL(page.url()).pathname;
  });

  await test.step("Pusta lista", async () => {
    await page.goto(listUrl);
    await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Zakupy" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Lista jest pusta" })).toBeVisible();
  });

  await test.step("Składniki na 6 porcji, z nową nazwą i bez tego, co w domu", async () => {
    await page.goto(recipeUrl);
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByRole("button", { name: "Więcej porcji" }).click();
    await page.getByText("Dodaj do listy zakupów", { exact: true }).click();
    const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    await expect(sheet.getByLabel("Porcje na liście", { exact: true })).toHaveText("6 porcji");
    await expect(sheet.getByLabel("Kup: oliwy")).not.toBeChecked();
    await expect(sheet.getByLabel("Kup: dyni")).toBeChecked();
    const pumpkin = sheet.getByLabel("Nazwa na liście: dyni");
    await expect(pumpkin).toHaveValue("dyni");
    await expect(sheet.locator(".list-sheet-row", { has: page.getByLabel("Nazwa na liście: dyni") })).toContainText("1,5 kg");
    await expect(sheet.getByLabel("zapamiętaj nazwę (dyni)")).toHaveCount(0);
    await pumpkin.fill("dynia");
    await expect(sheet.getByLabel("zapamiętaj nazwę (dyni)")).toBeChecked();
    await sheet.getByRole("button", { name: "Dodaj 2 pozycje do listy" }).click();
    await expect(sheet.locator(".list-sheet-notice")).toContainText("Dodano 2 pozycje z przepisu „Zupa dyniowa”.");
    await sheet.getByRole("link", { name: "Przejdź do listy" }).click();
    await expect(page).toHaveURL(listUrl);
    await expect(aisle(page, "Warzywa i owoce").getByRole("button", { name: "dynia, 1,5 kg" })).toBeVisible();
    await expect(item(page, /^dynia/)).toContainText("z przepisu: Zupa dyniowa");
    await expect(page.getByRole("button", { name: "bulionu, 750 ml" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^oliwy/ })).toHaveCount(0);
  });

  await test.step("Szybkie dopisywanie scala ilości i trafia do działów", async () => {
    const quickAdd = page.getByLabel("Dodaj do listy", { exact: true });
    await expect(quickAdd).toHaveAttribute("placeholder", "np. mleko 2 l");
    await quickAdd.fill("dynia 1 kg");
    await quickAdd.press("Enter");
    await expect(page.getByRole("button", { name: "dynia, 2,5 kg" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^dynia/ })).toHaveCount(1);
    await expect(quickAdd).toHaveValue("");
    await expect(quickAdd).toBeFocused();
    await quickAdd.fill("mleko 2 l");
    await quickAdd.press("Enter");
    await expect(aisle(page, "Nabiał").getByRole("button", { name: "mleko, 2 l" })).toBeVisible();

    // A pasted list keeps its lines: each one becomes an item.
    await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>("input[name=text]")!;
      input.focus();
      const data = new DataTransfer();
      data.setData("text/plain", "banany 6\nszampon");
      input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    const pasted = page.getByRole("textbox", { name: "Dodaj do listy", exact: true });
    await expect(pasted).toHaveValue("banany 6\nszampon");
    await expect(page.getByText("Każda linia to osobna pozycja.", { exact: false })).toBeVisible();
    await pasted.press("Enter");
    await expect(aisle(page, "Warzywa i owoce").getByRole("button", { name: "banany, 6" })).toBeVisible();
    await expect(aisle(page, "Chemia i dom").getByRole("button", { name: "szampon", exact: true })).toBeVisible();
    await expect(page.getByText("Każda linia to osobna pozycja.", { exact: false })).toHaveCount(0);
    await expect(quickAdd).toBeFocused();
    await expect(quickAdd).toHaveValue("");
  });

  await test.step("Edycja pozycji", async () => {
    await page.getByRole("button", { name: "Edytuj: bulionu" }).click();
    const editor = page.getByRole("form", { name: "Edytuj pozycję bulionu" });
    await expect(editor.getByLabel("Ilość")).toHaveValue("750");
    await editor.getByLabel("Nazwa").fill("bulion warzywny");
    await editor.getByLabel("Ilość").fill("1,5");
    await editor.getByLabel("Jednostka").selectOption("l");
    await editor.getByLabel("Dział").selectOption("suche");
    await editor.getByRole("button", { name: "Zapisz" }).click();
    await expect(editor).toBeHidden();
    await expect(aisle(page, "Produkty suche").getByRole("button", { name: "bulion warzywny, 1,5 l" })).toBeVisible();
  });

  await test.step("Bez JavaScriptu szybkie dopisywanie też działa", async () => {
    const noScript = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    try {
      const plain = await noScript.newPage();
      await plain.goto(listUrl);
      await plain.getByLabel("Dodaj do listy", { exact: true }).fill("chleb");
      await plain.getByLabel("Dodaj do listy", { exact: true }).press("Enter");
      await expect(aisle(plain, "Pieczywo").getByText("chleb", { exact: true })).toBeVisible();

      // The Pulpit expense sheet must stay usable without JavaScript (the form is enabled in server-rendered HTML).
      await plain.goto(`/?dom=${householdId}`);
      await plain.locator("summary").filter({ hasText: "Dodaj wydatek", visible: true }).first().click();
      const expense = plain.getByRole("form", { name: "Dodaj wydatek" });
      await expect(expense.getByRole("button", { name: "Zapisz wydatek" })).toBeEnabled();
      await expense.getByLabel("Opis wydatku").fill("Pieczywo bez JS");
      await expense.getByLabel("Kwota w PLN").fill("7,50");
      await expense.getByLabel("Kategoria").selectOption("food");
      await expense.getByRole("button", { name: "Zapisz wydatek" }).click();
      await plain.goto(`/budzet?dom=${householdId}&widok=wydatki`);
      await expect(plain.getByText("Pieczywo bez JS").first()).toBeAttached();
    } finally {
      await noScript.close();
    }
  });

  const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const member = await memberContext.newPage();
    await test.step("Drugi domownik widzi odhaczenie bez przeładowania", async () => {
      await page.goto(`/gospodarstwo?dom=${householdId}`);
      await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
      await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
      await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
      const invitation = await mailLink(request, memberEmail, invitationSubject);
      await member.goto(invitation.url);
      await signup(member, "Olek testowy", memberEmail);
      await expect(member).toHaveURL(invitation.url);
      await member.getByRole("button", { name: "Wyślij link potwierdzający" }).click();
      const verification = await mailLink(request, memberEmail, verificationSubject);
      await member.goto(verification.url);
      await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
      await expect(member).not.toHaveURL(/zaproszenie/);

      await member.goto(listUrl);
      await expect(member.getByRole("button", { name: "mleko, 2 l" })).toBeVisible();
      await noHorizontalScroll(member, 390);

      await page.goto(listUrl);
      const milk = page.getByRole("button", { name: "mleko, 2 l" });
      await milk.click();
      await expect(page.getByRole("heading", { name: "Kupione (1)" })).toBeVisible();
      await expect(aisle(page, "Nabiał")).toHaveCount(0);
      await page.getByRole("heading", { name: "Kupione (1)" }).click();
      await expect(milk).toHaveAttribute("aria-pressed", "true");

      // No reload: the open list refreshes itself while visible.
      await expect(member.getByRole("heading", { name: "Kupione (1)" })).toBeVisible({ timeout: 25_000 });
      await expect(aisle(member, "Nabiał")).toHaveCount(0);
      await member.setViewportSize({ width: 360, height: 780 });
      await noHorizontalScroll(member, 360);

      await member.getByRole("button", { name: "dynia, 2,5 kg" }).click();
      await expect(member.getByRole("heading", { name: "Kupione (2)" })).toBeVisible();
      // The member's tick shows at once; the save may still be on its way, so reload until it is there.
      await expect(async () => {
        await page.reload();
        await expect(page.getByRole("heading", { name: "Kupione (2)" })).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
    });
  } finally {
    await memberContext.close();
  }

  await test.step("Wydatek za kupione z paska nad listą, potem czyszczenie", async () => {
    const bar = page.getByRole("region", { name: "Kupione bez wydatku" });
    await expect(bar).toContainText("2 kupione bez wydatku");
    const expense = await openExpenseSheet(bar.locator("summary").filter({ hasText: "Zapisz wydatek" }));
    // The e2e app has a (fake) receipt reader, so the sheet offers it too (tests/e2e/receipt.spec.ts).
    await expect(expense.getByRole("button", { name: "Ze zdjęcia" })).toBeVisible();
    await expect(expense.getByLabel("Opis wydatku")).toHaveValue("Zakupy spożywcze");
    await expect(expense.getByLabel("Kategoria", { exact: true })).toHaveValue("food");
    await expect(expense.getByRole("checkbox", { name: "mleko 2 l" })).toBeChecked();
    await expect(expense.getByRole("checkbox", { name: "dynia 2,5 kg" })).toBeChecked();
    await expense.getByLabel("Kwota w PLN").fill("87,40");
    await expense.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(expense.getByRole("status")).toHaveText("Zapisano wydatek i rozliczono 2 pozycje.");
    await expense.getByRole("button", { name: "Zamknij", exact: true }).click();
    await expect(bar).toHaveCount(0);
    await page.getByRole("heading", { name: "Kupione (2)" }).click();
    await expect(item(page, /^mleko/)).toContainText(/Zakupy spożywcze · zakup 87,40\s*zł/);

    await page.getByText("Wyczyść kupione", { exact: true }).click();
    const confirm = page.getByRole("form", { name: "Potwierdź czyszczenie kupionych" });
    await expect(confirm).toContainText("wszystko, co kupione (2 pozycje)");
    await expect(confirm).not.toContainText("bez wydatku");
    await confirm.getByRole("button", { name: "Tak, wyczyść" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Usunięto z listy 2 pozycje." })).toBeFocused();
    await expect(page.getByRole("heading", { name: /^Kupione/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^mleko/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "bulion warzywny, 1,5 l" })).toBeVisible();

    await page.goto(`/budzet?dom=${householdId}&widok=wydatki`);
    const row = page.locator(".expense-row").filter({ hasText: "Zakupy spożywcze" });
    await expect(row).toContainText("87,40");
    await expect(row).toContainText("Żywność");
  });

  await test.step("Następnym razem przepis pamięta nazwę na liście", async () => {
    await page.goto(recipeUrl);
    await page.getByText("Dodaj do listy zakupów", { exact: true }).click();
    const sheet = page.getByRole("form", { name: "Dodaj do listy zakupów" });
    await expect(sheet.getByLabel("Porcje na liście", { exact: true })).toHaveText("4 porcje");
    await expect(sheet.getByLabel("Nazwa na liście: dyni")).toHaveValue("dynia");
    await expect(sheet.getByLabel("zapamiętaj nazwę (dyni)")).not.toBeChecked();
    await expect(sheet.locator(".list-sheet-row", { has: page.getByLabel("Nazwa na liście: dyni") })).toContainText("1 kg");
  });
});
