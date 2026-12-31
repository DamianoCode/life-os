import "dotenv/config";
import { expect, test, type Page } from "./test";
import { addButton } from "./add-button";
import { Client } from "pg";
import { requiredEnv } from "../../src/lib/env";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { formatAmount, lastDayOfMonth } from "../../src/modules/budget/plan";
import { shiftMonth } from "../../src/modules/budget/summary";
import { signUpWithHousehold } from "./signup";

const phone = { width: 390, height: 844 };
const today = todayInWarsaw();
const month = today.slice(0, 7);
const zl = (pln: number) => formatAmount(BigInt(Math.round(pln * 100)));
/** Amounts are written with non-breaking spaces; `toContainText` compares with ordinary ones. */
const plain = (value: string) => value.replace(/\s/g, " ");
const bills = (dom: string, view = "oplaty") => `/budzet?dom=${encodeURIComponent(dom)}&widok=${view}`;
const row = (page: Page, name: string) => page.locator(".bill-terms > li").filter({ has: page.locator(".bill-term-name", { hasText: name }) });
const card = (page: Page, name: string) => page.locator(".bill-card").filter({ has: page.getByRole("heading", { name, exact: true }) });
const total = (page: Page) => page.locator(".bills-view .bills-total");

async function addBill(page: Page, fields: { name: string; amount: string; variable?: boolean; payer?: string; first?: string; category?: string }) {
  await page.locator(".bills-heading summary").click();
  const form = page.getByRole("form", { name: "Dodaj opłatę" });
  await form.getByLabel("Nazwa").fill(fields.name);
  await form.getByLabel(/^(Kwota opłaty|Szacowana kwota)/).fill(fields.amount);
  if (fields.variable) await form.getByLabel(/Kwota jest za każdym razem inna/).check();
  await form.getByLabel("Najbliższy termin").fill(fields.first ?? today);
  await form.getByLabel("Kategoria budżetu").selectOption(fields.category ?? "housing");
  if (fields.payer) await form.getByLabel("Kto zwykle płaci").selectOption({ label: fields.payer });
  await form.getByRole("button", { name: "Zapisz opłatę" }).click();
  await expect(card(page, fields.name)).toBeVisible();
}

/** As if the household's bills had been added long ago; the application always writes today. */
async function backdate(dom: string, day: string) {
  const database = new Client({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
  await database.connect();
  try {
    await database.query("update recurring_bills set created_on = $1 where household_id = $2", [day, dom]);
  } finally {
    await database.end();
  }
}

test("stałe opłaty na telefonie: jedno dotknięcie zapisuje wydatek, a pomyłkę można cofnąć", async ({ page }) => {
  await page.setViewportSize(phone);
  const dom = await signUpWithHousehold(page);
  await page.goto(bills(dom));
  await expect(page.getByText(/Dodaj czynsz, prąd albo subskrypcje/)).toBeVisible();

  await test.step("Błędne pola zostają w arkuszu razem z tym, co wpisano", async () => {
    await page.locator(".bills-heading summary").click();
    const form = page.getByRole("form", { name: "Dodaj opłatę" });
    await expect(form.getByLabel("Nazwa")).toBeFocused();
    await form.getByLabel("Nazwa").fill("Czynsz");
    await form.getByLabel("Kwota opłaty").fill("0");
    await form.getByLabel("Kategoria budżetu").selectOption("housing");
    await form.getByRole("button", { name: "Zapisz opłatę" }).click();
    await expect(form.getByLabel("Kwota opłaty")).toBeFocused();
    await expect(form.getByLabel("Kwota opłaty")).toHaveAccessibleDescription("Podaj kwotę większą od zera, np. 12,50.");
    await expect(form.getByLabel("Nazwa")).toHaveValue("Czynsz");
    await expect(form.getByLabel("Kategoria budżetu")).toHaveValue("housing");
    await page.keyboard.press("Escape");
  });
  await page.goto(bills(dom));
  await addBill(page, { name: "Czynsz", amount: "1200", payer: "Iga testowa" });
  await addBill(page, { name: "Prąd", amount: "210", variable: true, payer: "Iga testowa", category: "bills" });
  await expect(total(page)).toContainText(`W tym miesiącu zostało do zapłaty ok. ${plain(zl(1410))}`);

  await test.step("Stała kwota: jedno dotknięcie, potwierdzenie i fokus", async () => {
    await row(page, "Czynsz").getByRole("button", { name: /^Zapłacone/ }).click();
    const answer = row(page, "Czynsz").locator(".bill-answer");
    await expect(answer).toContainText(`Zapisano wydatek: ${plain(zl(1200))}, dziś, płatnik: Iga testowa.`);
    await expect(answer).toBeFocused();
    await expect(total(page)).toContainText(`ok. ${plain(zl(210))}`);
  });

  await test.step("Cofnij anuluje wydatek i przywraca termin", async () => {
    await row(page, "Czynsz").getByRole("button", { name: /^Cofnij zapłatę/ }).click();
    await expect(row(page, "Czynsz")).toContainText("termin wrócił do zapłaty");
    await expect(row(page, "Czynsz").getByRole("button", { name: /^Zapłacone/ })).toBeVisible();
  });

  await test.step("Zmienna kwota: arkusz z podpowiedzią", async () => {
    await row(page, "Prąd").locator("summary", { hasText: "Zapłacone" }).click();
    const form = page.getByRole("form", { name: "Zapłać: Prąd" });
    await expect(form.getByLabel("Zapłacona kwota")).toBeFocused();
    await expect(form.getByLabel("Zapłacona kwota")).toHaveValue("210,00");
    await expect(form.getByLabel("Data zapłaty")).toHaveValue(today);
    await form.getByLabel("Zapłacona kwota").fill("222,50");
    await form.getByRole("button", { name: "Zapisz zapłatę" }).click();
    await expect(row(page, "Prąd")).toContainText(plain(zl(222.5)));
    await expect(row(page, "Prąd").locator(".bill-answer")).toContainText("Zapisano wydatek");
  });

  await test.step("Wydatek jest w Budżecie, a jego anulowanie tam też przywraca termin", async () => {
    await row(page, "Prąd").getByRole("link", { name: /^Zobacz wydatek/ }).click();
    const expense = page.locator(".expense-list > li:target");
    await expect(expense).toContainText("Prąd");
    await expense.locator("summary").first().click();
    await expense.getByText("Anuluj błędny wpis").first().click();
    await expense.getByLabel(/Powód/).fill("Zła kwota");
    await expense.getByRole("button", { name: "Potwierdź anulowanie" }).click();
    await expect(expense).toContainText("Anulowany");
    await page.goto(bills(dom));
    await expect(row(page, "Prąd").locator("summary", { hasText: "Zapłacone" })).toBeVisible();
  });

  await test.step("Bez sieci: czytelny błąd, a ponowienie zapisuje raz", async () => {
    await page.context().setOffline(true);
    await row(page, "Czynsz").getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(page.locator(".bills-view").getByText("Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.")).toBeVisible();
    await page.context().setOffline(false);
    await row(page, "Czynsz").getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(row(page, "Czynsz").locator(".bill-answer")).toContainText("Zapisano wydatek");
    await page.goto(bills(dom, "wydatki"));
    await expect(page.locator(".expense-list > li:not(.expense-canceled)", { hasText: "Czynsz" })).toHaveCount(1);
  });
});

test("stałe opłaty: dwie karty naraz, zaległości, pominięcie, dołączenie i zmiana od terminu", async ({ page }) => {
  await page.setViewportSize(phone);
  const dom = await signUpWithHousehold(page);
  const previous = shiftMonth(month, -1);
  await page.goto(bills(dom));
  await addBill(page, { name: "Internet", amount: "60", payer: "Iga testowa", first: `${previous}-01`, category: "bills" });
  // Nothing from before the day it was added.
  await expect(row(page, "Internet")).toHaveCount(today.endsWith("-01") ? 1 : 0);
  await backdate(dom, `${previous}-01`);
  await page.reload();
  await expect(row(page, "Internet")).toHaveCount(2);
  await expect(row(page, "Internet").first()).toContainText("po terminie");
  await expect(total(page)).toContainText(`W tym zaległe z wcześniejszych miesięcy: ${plain(zl(60))}`);

  await test.step("Druga karta z tym samym terminem nie zapisuje drugiego wydatku", async () => {
    const other = await page.context().newPage();
    await other.setViewportSize(phone);
    await other.goto(bills(dom));
    await row(page, "Internet").first().getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(row(page, "Internet").first().locator(".bill-answer")).toContainText("Zapisano wydatek");
    await row(other, "Internet").first().getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(row(other, "Internet").first()).toContainText("Nic nie zapisano drugi raz");
    await other.goto(bills(dom, "wydatki"));
    await expect(other.locator(".expense-list > li", { hasText: "Internet" })).toHaveCount(1);
    await other.close();
  });

  const current = row(page, "Internet").last();
  await test.step("Pomiń i cofnij", async () => {
    await current.locator("summary", { hasText: "Więcej" }).click();
    await page.getByRole("button", { name: "Pomiń ten termin" }).click();
    await expect(current).toContainText("Pominięte");
    await expect(total(page)).toContainText("wszystko zapłacone");
    await current.getByRole("button", { name: /^Cofnij pominięcie/ }).click();
    await expect(current).toContainText("Termin wrócił do zapłaty.");
  });

  await test.step("Zmiana kwoty od następnego miesiąca nie rusza bieżącego", async () => {
    const next = shiftMonth(month, 1);
    await card(page, "Internet").locator("summary", { hasText: "Zmień" }).click();
    const form = page.getByRole("form", { name: "Zmień opłatę Internet" });
    await form.getByLabel("Kwota i termin: zmiana od").selectOption(next);
    await form.getByLabel("Kwota opłaty").fill("75");
    await form.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(card(page, "Internet")).toContainText("Zapisano zmiany.");
    await expect(current).toContainText(plain(zl(60)));
    await page.goto(`${bills(dom)}&miesiac=${next}`);
    await expect(row(page, "Internet")).toContainText(plain(zl(75)));
    await page.goto(bills(dom));
  });

  await test.step("Dołączenie wydatku wpisanego ręcznie", async () => {
    await page.goto(bills(dom, "wydatki"));
    await page.goto(bills(dom, "przeglad"));
    await expect(page.locator('form[aria-label="Dodaj wydatek"][data-ready="true"]')).toBeAttached();
    await addButton(page, "wydatek").click();
    const expense = page.getByRole("form", { name: "Dodaj wydatek" });
    await expect(expense.getByLabel("Kwota w PLN")).toBeFocused();
    await expense.getByLabel("Kwota w PLN").fill("61,50");
    await expense.getByLabel("Opis wydatku").fill("Przelew za sieć");
    await expense.getByLabel("Kategoria", { exact: true }).selectOption("bills");
    await expense.getByRole("button", { name: "Zapisz wydatek" }).click();
    await expect(expense.getByText("Zapisano wydatek.")).toBeVisible();
    await page.goto(bills(dom));
    await current.locator("summary", { hasText: "Więcej" }).click();
    const form = page.getByRole("form", { name: "Dołącz wydatek: Internet" });
    const option = form.locator("option", { hasText: "Przelew za sieć" });
    await form.getByLabel("Wybierz wydatek").selectOption((await option.getAttribute("value"))!);
    await form.getByRole("button", { name: "Dołącz do terminu" }).click();
    await expect(current).toContainText("Budżet się nie zmienił.");
    await expect(current).toContainText(plain(zl(61.5)));
    await expect(card(page, "Internet")).toContainText("o 1,50 zł więcej niż poprzednio");
    await expect(current.getByRole("button", { name: /^Odłącz/ })).toBeVisible();
  });

  await test.step("Zakończenie zostawia historię", async () => {
    await card(page, "Internet").locator("summary", { hasText: "Zakończ" }).click();
    await page.getByRole("button", { name: "Zakończ opłatę" }).click();
    await page.getByText("Zakończone (1)").click();
    await expect(card(page, "Internet")).toContainText("Zakończona");
    await card(page, "Internet").getByText("Zapłacone rachunki").click();
    await expect(card(page, "Internet").locator(".bill-history li")).toHaveCount(2);
  });
});

test("stałe opłaty w Przeglądzie, Planie, Kalendarzu i na Pulpicie", async ({ page }) => {
  await page.setViewportSize(phone);
  const dom = await signUpWithHousehold(page);
  const lastDay = lastDayOfMonth(month);
  await page.goto(bills(dom));
  await addBill(page, { name: "Czynsz", amount: "900", payer: "Iga testowa", first: lastDay });

  await page.goto(bills(dom, "przeglad"));
  await expect(page.locator(".overview-side").getByText(/W tym miesiącu zostało do zapłaty/)).toContainText(plain(zl(900)));

  await page.goto(bills(dom, "plan"));
  const limit = page.getByRole("textbox", { name: "Mieszkanie", exact: true });
  await expect(limit).toHaveValue("0,00");
  await expect(limit).toHaveAccessibleDescription(`Stałe opłaty: ${zl(900)}`);
  await limit.fill("800");
  await expect(limit).toHaveAccessibleDescription(`Stałe opłaty: ${zl(900)}, o ${zl(100)} ponad limit`);

  await page.goto(`/kalendarz?dom=${dom}&widok=agenda&dzien=${lastDay}`);
  const entry = page.locator('.cal-entry[data-kind="bill"]').first();
  await expect(entry).toContainText("Czynsz");
  await expect(entry).toContainText(`${plain(zl(900))} · do zapłaty`);
  await page.locator(".cal-filters > summary").click();
  await page.getByRole("link", { name: "Ukryj: Opłaty" }).click();
  await expect(page.locator('.cal-entry[data-kind="bill"]')).toHaveCount(0);
  await page.goto(`/kalendarz?dom=${dom}&widok=agenda&dzien=${lastDay}&rodzaje=wszystkie`);
  await entry.click();
  await expect(page).toHaveURL(/widok=oplaty#oplata-/);
  await expect(row(page, "Czynsz")).toBeInViewport();

  await page.goto(`/?dom=${dom}`);
  const widget = page.getByRole("region", { name: "Stałe opłaty" });
  await expect(widget).toContainText(plain(zl(900)));
  if (Number(lastDay.slice(8)) - Number(today.slice(8)) <= 14) {
    await expect(widget).toContainText(lastDay === today ? "dziś" : /jutro|\d/);
    await widget.getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(widget).toContainText("Zapisano wydatek");
    await expect(widget).toContainText("W tym miesiącu wszystko zapłacone.");
  }
});

test("stałe opłaty bez JavaScriptu: dodanie, zapłacenie i błąd w formularzu", async ({ page, browser }) => {
  const dom = await signUpWithHousehold(page);
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: phone, storageState: await page.context().storageState() });
  const noScript = await context.newPage();
  await noScript.goto(bills(dom));
  await addBill(noScript, { name: "Czynsz", amount: "500", payer: "Iga testowa" });
  await expect(noScript.getByText("Dodano opłatę.")).toBeVisible();
  await addBill(noScript, { name: "Prąd", amount: "100", variable: true, payer: "Iga testowa" });

  await row(noScript, "Czynsz").getByRole("button", { name: /^Zapłacone/ }).click();
  await expect(row(noScript, "Czynsz")).toContainText(`Zapisano wydatek: ${plain(zl(500))}`);

  await row(noScript, "Prąd").locator("summary", { hasText: "Zapłacone" }).click();
  const form = noScript.getByRole("form", { name: "Zapłać: Prąd" });
  await form.getByLabel("Zapłacona kwota").fill("abc");
  await form.getByRole("button", { name: "Zapisz zapłatę" }).click();
  await expect(form.getByText("Podaj kwotę większą od zera, np. 12,50.")).toBeVisible();
  await expect(form.getByLabel("Zapłacona kwota")).toHaveValue("abc");
  await form.getByLabel("Zapłacona kwota").fill("104,20");
  await form.getByRole("button", { name: "Zapisz zapłatę" }).click();
  await expect(row(noScript, "Prąd")).toContainText(`Zapisano wydatek: ${plain(zl(104.2))}`);
  await noScript.setViewportSize({ width: 320, height: 640 });
  for (const view of ["oplaty", "przeglad"]) {
    await noScript.goto(bills(dom, view));
    if (process.env.BILLS_SHOTS) await noScript.screenshot({ path: `${process.env.BILLS_SHOTS}/bez-js-${view}-320.png` });
    expect(await noScript.evaluate(() => document.documentElement.scrollWidth), view).toBeLessThanOrEqual(320);
  }
  await context.close();
});

test("stałe opłaty mieszczą się przy 320 i 390 px, także z długimi nazwami", async ({ page }) => {
  await page.setViewportSize(phone);
  const dom = await signUpWithHousehold(page);
  const previous = shiftMonth(month, -1);
  await page.goto(bills(dom));
  await addBill(page, { name: "Czynsz do spółdzielni mieszkaniowej z funduszem remontowym", amount: "12345,67", payer: "Iga testowa", first: `${previous}-28` });
  await addBill(page, { name: "Prąd", amount: "210", variable: true, category: "bills" });
  await backdate(dom, `${previous}-01`);
  const shots = process.env.BILLS_SHOTS;
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    for (const [name, path] of [["oplaty", bills(dom)], ["przeglad", bills(dom, "przeglad")], ["plan", bills(dom, "plan")], ["pulpit", `/?dom=${dom}`],
      ["kalendarz", `/kalendarz?dom=${dom}&widok=agenda`]]) {
      await page.goto(path);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}-okno.png` });
      const wide = await page.evaluate((limit) => [...document.querySelectorAll('main *')].filter((element) => element.getBoundingClientRect().right > limit + 1 && element.checkVisibility() && !element.closest('.sr-only'))
        .map((element) => `${element.tagName}.${element.className}`).slice(0, 8), width);
      expect(wide, `${name} ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} ${width}`).toBeLessThanOrEqual(width);
    }
    await page.goto(bills(dom));
    await expect(page.locator(".budget-tabbar a", { hasText: "Opłaty" })).toHaveAttribute("aria-current", "page");
    for (const [name, open] of [
      ["dodaj", page.locator(".bills-heading summary")], ["wiecej", row(page, "Czynsz").first().locator("summary", { hasText: "Więcej" })],
      ["zmien", card(page, "Prąd").locator("summary", { hasText: "Zmień" })], ["zaplac", row(page, "Prąd").locator("summary", { hasText: "Zapłacone" })],
    ] as const) {
      await open.click();
      const dialog = page.locator("dialog:modal");
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), `${name} ${width}`).toBe(true);
      await page.waitForTimeout(shots ? 350 : 0);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png` });
      await page.keyboard.press("Escape");
    }
    await row(page, "Czynsz").first().getByRole("button", { name: /^Zapłacone/ }).click();
    await expect(row(page, "Czynsz").first().locator(".bill-answer")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/zaplacone-${width}.png` });
    // The five sections share one row, also with an expense to count.
    const tops = await page.locator(".budget-tabbar a").evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().top)));
    expect(tops).toHaveLength(5);
    expect(new Set(tops).size).toBe(1);
    await row(page, "Czynsz").first().getByRole("button", { name: /^Cofnij zapłatę/ }).click();
    await expect(row(page, "Czynsz").first()).toContainText("termin wrócił do zapłaty");
  }
  await row(page, "Czynsz").first().getByRole("button", { name: /^Zapłacone/ }).click();
  await expect(row(page, "Czynsz").first().locator(".bill-answer")).toBeVisible();
  // Wide screens: nothing sticks out, and a bill's own actions stand in its first row.
  for (const width of [840, 1024, 1280, 1500, 1733]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(bills(dom));
    expect(await page.evaluate(() => document.documentElement.scrollWidth), String(width)).toBeLessThanOrEqual(width);
    const tops = await Promise.all([".bill-card h3", ".bill-card .bill-term-actions"].map(async (part) => (await page.locator(part).first().boundingBox())!.y));
    expect(Math.abs(tops[0] - tops[1]), String(width)).toBeLessThan(20);
    const [due, all] = await Promise.all([0, 1].map(async (index) => (await page.locator(".bills-view > section").nth(index).boundingBox())!));
    if (width >= 1600) expect(all.x, String(width)).toBeGreaterThan(due.x + due.width);
    else expect(all.y, String(width)).toBeGreaterThan(due.y + due.height);
    if (shots) await page.screenshot({ path: `${shots}/szeroko-${width}.png` });
  }
});
