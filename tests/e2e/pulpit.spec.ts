import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { saveLayout, showCard } from "./customize";
import { nearDayLabel } from "../../src/app/_calendar/calendar-text";
import { addDays } from "../../src/lib/iso-day";
import { formatAmount } from "../../src/modules/budget/plan";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { mailLink } from "./mailpit";
import { fillSignupEmail, invitationPage } from "./signup";
import { allSent } from "./shopping-list";

async function signUp(page: Page) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await fillSignupEmail(page, email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page).toHaveURL("/");
  return { email, password };
}

async function household(page: Page, name: string) {
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill(name);
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

const widgetOrder = (page: Page) => page.getByRole("main").locator("[data-widget]")
  .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-widget")));

test("pulpit bez gospodarstwa pokazuje dzień, zadania i drogę do gospodarstwa", async ({ page }) => {
  await signUp(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^(Dzień dobry|Dobry wieczór), Iga$/);
  await expect(main.locator("time").first()).toHaveAttribute("datetime", todayInWarsaw());
  await expect(page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Na dziś" })).toContainText("Nic zaległego ani zaplanowanego na dziś.");
  await expect(main.getByRole("textbox", { name: "Co dodać?" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Budżet domu" }).getByRole("link", { name: /Utwórz gospodarstwo/ }))
    .toHaveAttribute("href", "/gospodarstwo");
});

test("pulpit z gospodarstwem: szybkie dodawanie i linki do modułów", async ({ page }) => {
  await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom pulpitu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const main = page.getByRole("main");
  await expect(main.locator(".pulpit-header .page-title").getByText(/· Dom pulpitu/)).toBeVisible();

  // What is written in the Pulpit's field shows up on its cards: the task in "Na dziś", the expense in the month.
  const month = page.getByRole("region", { name: "Podsumowanie miesiąca" });
  await expect(month).toContainText("Brak planu");
  await expect(page.locator(".shell-add kbd")).toHaveCount(1);
  await main.getByRole("textbox", { name: "Co dodać?" }).fill("dziś wynieść śmieci, 12,50 zł chleb");
  await page.keyboard.press("Enter");
  const sheet = page.locator("dialog.capture-sheet");
  await sheet.getByLabel("Kto płaci").selectOption({ label: "Iga testowa (Ty), prywatnie" });
  await sheet.getByRole("button", { name: "Zapisz 2 wpisy" }).click();
  await expect(sheet.getByRole("heading", { name: "Zapisano 2 wpisy" })).toBeVisible();
  await sheet.getByRole("button", { name: "Gotowe" }).click();
  await expect(page.getByRole("region", { name: "Na dziś" }).getByText("Wynieść śmieci", { exact: true })).toBeVisible();
  await expect(month.getByText(formatAmount(1_250n))).toBeVisible();

  // Phone: one column, actions in reach, nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1280, height: 900 });

  // The missing plan has a direct action. The task agenda links to Zadania.
  await month.getByRole("link", { name: "Utwórz plan" }).click();
  await expect(page).toHaveURL(`/budzet?dom=${householdId}&widok=plan#budget-plan-heading`);
  await expect(page.getByRole("heading", { name: "Utwórz plan", level: 2 })).toBeVisible();
  await page.goBack();
  await page.getByRole("region", { name: "Na dziś" }).getByRole("link", { name: /Wszystkie zadania/ }).click();
  await expect(page).toHaveURL(`/zadania?dom=${householdId}`);
  await expect(page.getByText("Wynieść śmieci", { exact: true })).toBeVisible();
  await page.locator(".shell-sidebar").getByRole("link", { name: "Pulpit" }).click();
  await expect(page).toHaveURL(`/?dom=${householdId}`);
});

const card = (page: Page, id: string) => page.locator(`[data-widget="${id}"]`);
const box = async (page: Page, id: string) => (await card(page, id).boundingBox())!;
const customize = (page: Page) => page.getByRole("link", { name: "Dostosuj", exact: true }).click();
const said = (page: Page) => page.locator(".pulpit-stage > .sr-only");

/** Cards must cover the board without a gap: their areas with the gaps around add up to the whole. */
async function expectNoHoles(page: Page) {
  const { cards, board, overflowing } = await page.evaluate(() => {
    const rect = (element: Element) => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { left, top, right, bottom }; };
    return {
      cards: [...document.querySelectorAll(".pulpit-card")].map(rect), board: rect(document.querySelector(".pulpit-board")!),
      overflowing: [...document.querySelectorAll<HTMLElement>(".pulpit-card .panel")].filter((panel) => panel.scrollHeight > panel.clientHeight + 1).map((panel) => panel.innerText),
    };
  });
  const area = cards.reduce((sum, { left, top, right, bottom }) => sum + (right - left + 16) * (bottom - top + 16), 0);
  expect(area / ((board.right - board.left + 16) * (board.bottom - board.top + 16))).toBeCloseTo(1, 2);
  expect(overflowing, "cards whose content does not fit").toEqual([]);
}

/** Drags with the mouse from the middle of an element by so many pixels. */
async function drag(page: Page, name: string, by: { x: number; y: number }) {
  const grip = page.getByRole("button", { name, exact: true });
  await grip.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const { x, y, width, height } = (await grip.boundingBox())!;
  const from = { x: x + width / 2, y: y + height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 4 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 });
}

test("dostosuj pulpit: przeciąganie, rozmiar, klawiatura i zapis na koncie", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { email, password } = await signUp(page);
  await household(page, "Dom układu");
  await expect.poll(() => widgetOrder(page)).toEqual(["today", "month", "bills", "shopping-list"]);
  await expectNoHoles(page);

  await test.step("W trybie edycji treść kart nie działa, a „Na dziś” nie da się ukryć", async () => {
    await customize(page);
    await expect(page.getByRole("region", { name: "Układ Pulpitu" })).toBeFocused();
    await expect(card(page, "month").locator(".pulpit-card-content")).toHaveAttribute("inert", "");
    await expect(page.getByRole("button", { name: "Ukryj: Miesiąc" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ukryj: Na dziś" })).toHaveCount(0);
  });

  await test.step("Mysz: karta idzie za wskaźnikiem, inne ustępują, a po puszczeniu zostaje", async () => {
    const before = await box(page, "month");
    await drag(page, "Przesuń: Miesiąc", { x: -before.x, y: 0 });
    await expect(page.locator(".pulpit-slot")).toBeVisible();
    await expect.poll(async () => (await box(page, "month")).x).toBeLessThan(before.x - 300);
    await page.mouse.up();
    await expect(page.locator(".pulpit-slot")).toHaveCount(0);
    await expect.poll(async () => (await box(page, "today")).y).toBeGreaterThan((await box(page, "month")).y + 100);
  });

  await test.step("Róg zmienia rozmiar, tylko w granicach karty", async () => {
    const before = await box(page, "month");
    await drag(page, "Zmień rozmiar: Miesiąc", { x: 900, y: 40 });
    await page.mouse.up();
    await expect.poll(async () => (await box(page, "month")).width / before.width).toBeGreaterThan(1.8);
    expect((await box(page, "month")).width / before.width).toBeLessThan(2.2);
  });

  await test.step("Klawiatura: spacja, strzałki, Escape cofa, spacja zostawia", async () => {
    const start = await box(page, "bills");
    const grip = page.getByRole("button", { name: "Przesuń: Stałe opłaty" });
    await grip.focus();
    await page.keyboard.press("Space");
    await expect(grip).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowUp");
    await expect(said(page)).toHaveText(/^Stałe opłaty: kolumna \d+ z 12, rząd \d+\.$/);
    await page.keyboard.press("Escape");
    await expect(said(page)).toHaveText(/^Cofnięto\./);
    expect((await box(page, "bills")).width).toBe(start.width);

    const size = page.getByRole("button", { name: "Zmień rozmiar: Stałe opłaty" });
    await size.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await expect(said(page)).toHaveText(/^Stałe opłaty: szerokość \d+ z 12, wysokość \d+\.$/);
    await page.keyboard.press("Enter");
    await expect(said(page)).toHaveText(/^Upuszczono\./);
    await expect(size).toBeFocused();
    expect((await box(page, "bills")).height).toBeGreaterThan(start.height + 40);
  });

  await test.step("Zapis zostaje po odświeżeniu i ponownym zalogowaniu", async () => {
    await saveLayout(page);
    await expect(page.getByRole("link", { name: "Dostosuj", exact: true })).toBeFocused();
    const order = await widgetOrder(page);
    const month = await box(page, "month");
    await page.reload();
    expect(await widgetOrder(page)).toEqual(order);
    expect((await box(page, "month")).width).toBe(month.width);
    await page.locator(".shell-sidebar").getByRole("button", { name: "Wyloguj" }).click();
    await expect(page).toHaveURL(/\/logowanie$/);
    await fillSignupEmail(page, email);
    await page.getByLabel("Hasło").fill(password);
    await page.getByRole("button", { name: "Zaloguj się" }).click();
    await expect(page).toHaveURL("/");
    expect((await box(page, "month")).width).toBe(month.width);
  });

  await test.step("„Anuluj” niczego nie zmienia, a „Ułóż automatycznie” usuwa dziury", async () => {
    const order = await widgetOrder(page);
    await customize(page);
    await page.getByRole("button", { name: "Ukryj: Lista zakupów" }).click();
    await expect(page.getByRole("button", { name: "Lista zakupów", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Anuluj" }).click();
    expect(await widgetOrder(page)).toEqual(order);
    await customize(page);
    await page.getByRole("button", { name: "Ułóż automatycznie" }).click();
    await saveLayout(page);
    await expectNoHoles(page);
  });

  await test.step("Wszystko ukryte: spokojna droga powrotna i domyślne karty", async () => {
    await customize(page);
    for (const label of ["Miesiąc", "Stałe opłaty", "Lista zakupów"]) await page.getByRole("button", { name: `Ukryj: ${label}` }).click();
    await saveLayout(page);
    await expect.poll(() => widgetOrder(page)).toEqual(["today"]);
    await expect(page.getByText("Wszystkie karty są ukryte.", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: /Dostosuj Pulpit/ }).click();
    await page.getByRole("button", { name: "Przywróć domyślne" }).click();
    await saveLayout(page);
    await expect.poll(() => widgetOrder(page)).toEqual(["today", "month", "bills", "shopping-list"]);
  });
});

test("wszystkie karty wypełniają pulpit bez dziur, także przy tekście 200%", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signUp(page);
  await household(page, "Dom kart");
  await customize(page);
  const shelf = page.getByRole("region", { name: "Dodaj kartę" });
  while (await shelf.count() > 0) await shelf.getByRole("button").first().click();
  await saveLayout(page);
  await expect(page.locator("[data-widget]")).toHaveCount(13);
  for (const width of [1733, 1318, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoHoles(page);
  }
  // Larger text: fewer columns, and whatever does not fit scrolls inside its card. Nothing scrolls the page sideways.
  await page.setViewportSize({ width: 1318, height: 1000 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1318);
  const lost = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pulpit-card .panel")]
    .filter((panel) => panel.scrollHeight > panel.clientHeight + 1 && getComputedStyle(panel).overflowY !== "auto").length);
  expect(lost).toBe(0);
});

test("pulpit na telefonie: kolejność przeciąganiem i klawiaturą, bez zmiany układu z komputera", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signUp(page);
  await household(page, "Dom telefonu");
  await customize(page);
  await page.getByRole("button", { name: "Zmień rozmiar: Miesiąc" }).focus();
  for (const key of ["Space", "ArrowUp", "Space"]) await page.keyboard.press(key);
  await saveLayout(page);
  const wide = await box(page, "shopping-list");

  await page.setViewportSize({ width: 390, height: 844 });
  await customize(page);
  await expect(page.getByRole("button", { name: "Zmień rozmiar: Miesiąc" })).toBeHidden();
  const row = await box(page, "month");
  await drag(page, "Przesuń: Miesiąc", { x: 0, y: row.height * 1.2 });
  await page.mouse.up();
  await expect.poll(() => widgetOrder(page)).toEqual(["today", "bills", "month", "shopping-list"]);
  const grip = page.getByRole("button", { name: "Przesuń: Lista zakupów" });
  await grip.focus();
  await page.keyboard.press("Space");
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowUp");
  await expect(said(page)).toHaveText("Lista zakupów: pozycja 1 z 4.");
  await page.keyboard.press("Space");
  await expect(grip).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await saveLayout(page);
  await expect.poll(() => widgetOrder(page)).toEqual(["shopping-list", "today", "bills", "month"]);

  await page.setViewportSize({ width: 1440, height: 1000 });
  const back = await box(page, "shopping-list");
  for (const side of ["x", "y", "width", "height"] as const) expect(back[side]).toBeCloseTo(wide[side], 0);
});

test.describe("bez JavaScriptu", () => {
  test("pulpit ma swój układ, a karty włącza zwykły formularz", async ({ browser, page, baseURL }) => {
    await signUp(page);
    const householdId = await household(page, "Dom bez skryptów");
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 1318, height: 900 } });
    try {
      const plain = await context.newPage();
      await plain.goto(`/?dom=${householdId}`);
      expect((await box(plain, "month")).y).toBe((await box(plain, "today")).y);
      await plain.getByRole("link", { name: "Dostosuj", exact: true }).click();
      const form = plain.getByRole("form", { name: "Dostosuj Pulpit" });
      await form.getByRole("checkbox", { name: /^Cele/ }).check();
      await form.getByRole("checkbox", { name: /^Miesiąc/ }).uncheck();
      await form.getByRole("button", { name: "Zapisz układ" }).click();
      await expect(plain).toHaveURL(`/?dom=${householdId}`);
      expect(await widgetOrder(plain)).toEqual(["today", "bills", "shopping-list", "goals"]);
      await plain.getByRole("link", { name: "Dostosuj", exact: true }).click();
      await form.getByRole("button", { name: "Przywróć domyślne" }).click();
      await expect(plain).toHaveURL(`/?dom=${householdId}`);
      expect(await widgetOrder(plain)).toEqual(["today", "month", "bills", "shopping-list"]);
    } finally {
      await context.close();
    }
  });
});

test("lista zakupów na pulpicie: domyślny skrót, szybkie dopisanie i pozycje drugiego domownika", async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom zakupów pulpitu");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  await expect.poll(() => widgetOrder(page)).toEqual(["today", "month", "bills", "shopping-list"]);

  const widget = page.getByRole("region", { name: "Lista zakupów" });
  await expect(widget.getByText("Lista jest pusta.")).toBeVisible();
  await expect(widget.getByRole("link", { name: /Cała lista/ })).toHaveAttribute("href", `/zakupy?dom=${householdId}`);

  const quickAdd = widget.getByLabel("Dodaj do listy", { exact: true });
  await quickAdd.fill("mleko 2 l");
  await quickAdd.press("Enter");
  await expect(widget.getByText("mleko", { exact: true })).toBeVisible();
  await expect(quickAdd).toHaveValue("");
  await quickAdd.fill("chleb");
  await quickAdd.press("Enter");
  // Shop order: bread (pieczywo) before milk (nabiał), whatever the order of adding.
  await expect(widget.locator(".pulpit-shopping-name")).toHaveText(["chleb", "mleko"]);
  await expect(widget.getByText("2 pozycje do kupienia")).toBeVisible();
  await expect(widget.locator("li").filter({ hasText: "mleko" })).toContainText("2 l");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });

  await widget.getByRole("link", { name: /Cała lista/ }).click();
  await expect(page).toHaveURL(`/zakupy?dom=${householdId}`);
  await expect(page.getByRole("region", { name: "Pieczywo" }).getByRole("button", { name: "chleb", exact: true })).toBeVisible();

  const memberEmail = `pulpit-member-${randomUUID()}@example.test`;
  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await page.goto(`/gospodarstwo?dom=${householdId}`);
    await page.getByLabel("Adres e-mail domownika").fill(memberEmail);
    await page.getByRole("button", { name: "Wyślij zaproszenie" }).click();
    await expect(page.getByRole("status").getByText("Wysłano zaproszenie.")).toBeVisible();
    const invitation = await mailLink(request, memberEmail, "Life OS — zaproszenie do gospodarstwa");
    await member.goto(invitation.url);
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await member.getByLabel("Imię").fill("Olek testowy");
    await fillSignupEmail(member, memberEmail);
    await member.getByLabel("Hasło").fill(randomUUID());
    await member.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(member).toHaveURL(invitationPage(invitation.url));
    await member.getByRole("button", { name: "Dołącz do gospodarstwa" }).click();
    await expect(member).not.toHaveURL(/zaproszenie/);

    await member.goto(`/zakupy?dom=${householdId}`);
    const memberAdd = member.getByLabel("Dodaj do listy", { exact: true });
    await memberAdd.fill("jabłka 1 kg");
    await memberAdd.press("Enter");
    await expect(member.getByRole("button", { name: "jabłka, 1 kg" })).toBeVisible();
    await allSent(member);
  } finally {
    await memberContext.close();
  }

  await page.goto(`/?dom=${householdId}`);
  await expect(widget.locator(".pulpit-shopping-name")).toHaveText(["jabłka", "chleb", "mleko"]);
  await expect(widget.getByText("3 pozycje do kupienia")).toBeVisible();
});

test("najbliższe 7 dni na pulpicie: prywatne bez gospodarstwa, potem wydarzenia, zadania i terminy domu", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page);
  const today = todayInWarsaw();
  const tomorrow = addDays(today, 1);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");

  async function addEvent(query: string, title: string, times: [string, string], visibility?: "Prywatne") {
    await page.goto(`/kalendarz?${query}panel=${today}&wydarzenie=nowe`);
    const form = dialog.getByRole("form", { name: "Nowe wydarzenie" });
    await form.getByLabel("Tytuł").fill(title);
    await form.getByLabel("Od", { exact: true }).fill(times[0]);
    await form.getByLabel("Do (opcjonalnie)").fill(times[1]);
    if (visibility) await form.getByRole("radio", { name: visibility }).check();
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(`/kalendarz?${query}panel=${today}`);
  }
  async function addTask(query: string, title: string, day: string) {
    await page.goto(`/kalendarz?${query}panel=${day}`);
    const quick = dialog.getByRole("form", { name: "Dodaj zadanie na ten dzień" });
    await quick.getByLabel("Nazwa zadania").fill(title);
    await quick.getByRole("button", { name: "Dodaj" }).click();
    await expect(quick.getByRole("status")).toHaveText("Dodano zadanie.");
  }

  await test.step("Bez gospodarstwa: włączenie karty i prywatne wpisy", async () => {
    await addEvent("", "Przegląd auta", ["09:00", "10:00"]);
    await addTask("", "Odebrać paczkę", tomorrow);
    await addTask("", "Daleki termin", addDays(today, 7));
    await page.goto("/");
    await showCard(page, "Najbliższe 7 dni");

    const widget = page.getByRole("region", { name: "Najbliższe 7 dni" });
    await expect(widget.locator("h3")).toHaveText(["Dziś", "Jutro"]);
    await expect(widget.locator(".cal-entry-title")).toHaveText(["Przegląd auta", "Odebrać paczkę"]);
    await expect(widget.getByRole("link", { name: /Przegląd auta\s*09:00–10:00 · Prywatne/ })).toBeVisible();
    await expect(widget.locator(".cal-private")).toHaveCount(1);
    await expect(widget.getByText("Daleki termin")).toHaveCount(0);
    await expect(widget.getByRole("link", { name: /Cały kalendarz/ })).toHaveAttribute("href", "/kalendarz?widok=agenda");
  });

  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom tygodnia");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom") ?? "";
  const dom = `dom=${householdId}&`;
  const inThree = addDays(today, 3);

  await test.step("Z gospodarstwem: wspólne wydarzenie, zadanie na jutro i termin za trzy dni", async () => {
    await addEvent(dom, "Dentysta", ["14:30", "15:15"]);
    await addEvent(dom, "Urodziny Oli", ["18:00", "20:00"], "Prywatne");
    await addTask(dom, "Wynieść śmieci", tomorrow);
    await page.goto(`/zapasy?dom=${householdId}`);
    const form = page.getByRole("form", { name: "Szybkie dodawanie do zapasów" });
    await form.getByLabel("Termin").fill(inThree);
    await form.getByLabel("Dodaj do zapasów", { exact: true }).fill("mleko 2 l");
    await form.getByLabel("Dodaj do zapasów", { exact: true }).press("Enter");
    await expect(form.getByRole("status")).toHaveText("Dodano do zapasów.");

    await page.goto(`/?dom=${householdId}`);
    await expect.poll(() => widgetOrder(page)).toContain("calendar-week");
    const widget = page.getByRole("region", { name: "Najbliższe 7 dni" });
    await expect(widget.locator("h3")).toHaveText(["Dziś", "Jutro", nearDayLabel(inThree, today)]);
    const day = (date: string) => widget.locator(`.pulpit-calendar-day[data-date="${date}"] .cal-entry-title`);
    await expect(day(today)).toHaveText(["Przegląd auta", "Dentysta", "Urodziny Oli"]);
    // Same-day tasks follow created_at, which a drifting test database clock can flip: any order.
    await expect(day(tomorrow)).toHaveCount(2);
    expect((await day(tomorrow).allTextContents()).sort()).toEqual(["Odebrać paczkę", "Wynieść śmieci"]);
    await expect(day(inThree)).toHaveText(["mleko"]);
    await expect(widget.locator(`.pulpit-calendar-day[data-date="${inThree}"] .cal-entry`)).toHaveAttribute("data-tone", "warn");
    await expect(widget.locator(".cal-private")).toHaveCount(2);
    await expect(widget.getByRole("link", { name: /Dentysta\s*14:30–15:15$/ })).toBeVisible();
    await expect(widget.getByText("Daleki termin")).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 900 });

    await widget.getByRole("link", { name: /Cały kalendarz/ }).click();
    await expect(page).toHaveURL(`/kalendarz?dom=${householdId}&widok=agenda`);
    await expect(page.locator(`.cal-agenda-day[data-date="${today}"]`).getByText("Dentysta")).toBeVisible();
  });
});
