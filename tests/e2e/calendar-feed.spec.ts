import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { todayInWarsaw } from "../../src/lib/warsaw-date";

async function signup(page: Page, name: string, email: string) {
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill(name);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
}

const weekdayCodes = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

test("kalendarz: prywatny link ICS — utworzenie, pobranie z wydarzeniem cyklicznym, nowy link i wyłączenie z potwierdzeniem, bez JS na telefonie", async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  const today = todayInWarsaw();
  const weekday = weekdayCodes[(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/logowanie");
  await signup(page, "Iga testowa", `feed-${randomUUID()}@example.test`);
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Dom z kanałem");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  const householdId = new URL(page.url()).searchParams.get("dom")!;

  await test.step("Wydarzenie co tydzień", async () => {
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda&panel=${today}&wydarzenie=nowe`);
    const form = page.getByRole("dialog").getByRole("form", { name: "Nowe wydarzenie" });
    await form.getByLabel("Tytuł").fill("Joga, sala 2");
    await form.getByLabel("Od", { exact: true }).fill("18:30");
    await form.getByLabel("Do (opcjonalnie)").fill("19:30");
    await form.getByLabel("Powtarzaj").selectOption("weekly");
    await form.getByRole("button", { name: "Dodaj wydarzenie" }).click();
    await expect(page).toHaveURL(new RegExp(`panel=${today}$`));
  });

  let first = "";
  await test.step("Utwórz link: adres https widać raz, z prośbą o zapisanie", async () => {
    await page.goto(`/kalendarz?dom=${householdId}&widok=agenda`);
    await page.getByRole("link", { name: "Subskrybuj w innym kalendarzu" }).click();
    await expect(page).toHaveURL(`/kalendarz/subskrypcja?dom=${householdId}`);
    await expect(page.getByRole("heading", { name: "Subskrybuj w innym kalendarzu" })).toBeVisible();
    await expect(page.getByRole("note")).toContainText("także prywatne");
    await page.getByRole("button", { name: "Utwórz link" }).click();
    const address = page.getByLabel("Adres kalendarza");
    await expect(address).toHaveValue(/^http:\/\/localhost:\d+\/kalendarz\/ics\/[A-Za-z0-9_-]{43}\.ics$/);
    first = await address.inputValue();
    await expect(page.getByText("Zapisz adres, np. w menedżerze haseł. Później go nie zobaczysz.")).toBeVisible();
    await expect(page.locator('a[href^="webcal:"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Kopiuj adres" })).toBeVisible();
    await expect(page.getByText(/Link jest włączony od/)).toBeVisible();
  });

  await test.step("Kanał: kalendarz z wydarzeniem cyklicznym, bez sesji", async () => {
    const response = await request.get(first, { headers: { cookie: "" } });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(response.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response.headers()["cache-control"]).toBe("private, no-cache");
    const body = await response.text();
    expect(body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(body).toContain("SUMMARY:Joga\\, sala 2");
    expect(body).toContain(`DTSTART;TZID=Europe/Warsaw:${today.replaceAll("-", "")}T183000`);
    expect(body).toContain(`RRULE:FREQ=WEEKLY;BYDAY=${weekday};UNTIL=21001231T225959Z;WKST=MO`);
    const cached = await request.get(first, { headers: { "If-None-Match": response.headers()["etag"] } });
    expect(cached.status()).toBe(304);
  });

  await test.step("Po odświeżeniu adresu już nie widać; nowy link unieważnia stary", async () => {
    await page.reload();
    await expect(page.getByLabel("Adres kalendarza")).toHaveCount(0);
    await expect(page.getByText(/Ostatnio pobrany/)).toBeVisible();
    // A second step first: "Anuluj" leaves the link as it is.
    await page.getByText("Utwórz nowy link", { exact: true }).click();
    const rotate = page.getByRole("group", { name: "Potwierdź nowy link" });
    await expect(rotate).toContainText("trzeba będzie dodać od nowa");
    await rotate.getByRole("button", { name: "Anuluj" }).click();
    await expect(rotate).toBeHidden();
    expect((await request.get(first)).status()).toBe(200);
    await page.getByText("Utwórz nowy link", { exact: true }).click();
    await rotate.getByRole("button", { name: "Tak, utwórz nowy link" }).click();
    const address = page.getByLabel("Adres kalendarza");
    await expect(address).toHaveValue(/\/kalendarz\/ics\//);
    const second = await address.inputValue();
    expect(second).not.toBe(first);
    expect((await request.get(first)).status()).toBe(404);
    expect((await request.get(second)).status()).toBe(200);

    await page.getByText("Wyłącz link", { exact: true }).click();
    const disable = page.getByRole("group", { name: "Potwierdź wyłączenie linku" });
    await expect(disable).toContainText("zostaną w nich");
    await disable.getByRole("button", { name: "Tak, wyłącz link" }).click();
    await expect(page.getByRole("status")).toHaveText(/Wyłączono link/);
    await expect(page.getByRole("button", { name: "Utwórz link" })).toBeVisible();
    expect((await request.get(second)).status()).toBe(404);
  });

  await test.step("Bez JavaScriptu na 390 px: adres jako zwykłe pole do zaznaczenia", async () => {
    const noScript = await browser.newContext({
      javaScriptEnabled: false, viewport: { width: 390, height: 844 }, storageState: await page.context().storageState(),
    });
    const phone = await noScript.newPage();
    await phone.goto(`/kalendarz/subskrypcja?dom=${householdId}`);
    await phone.getByRole("button", { name: "Utwórz link" }).click();
    const address = phone.getByLabel("Adres kalendarza");
    await expect(address).toHaveValue(/\/kalendarz\/ics\/[A-Za-z0-9_-]{43}\.ics$/);
    await expect(address).toBeVisible();
    await expect(phone.getByRole("button", { name: "Kopiuj adres" })).toHaveCount(0);
    const scrollWidth = await phone.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(390);
    const third = await address.inputValue();
    expect((await request.get(third)).status()).toBe(200);
    // The second step works without JavaScript too.
    await phone.getByText("Wyłącz link", { exact: true }).click();
    await phone.getByRole("button", { name: "Tak, wyłącz link" }).click();
    await expect(phone.getByRole("status")).toHaveText(/Wyłączono link/);
    expect((await request.get(third)).status()).toBe(404);
    await noScript.close();
  });
});
