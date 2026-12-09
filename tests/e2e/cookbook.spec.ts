import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Cookbook import, server side (the screen: cookbook-import.spec.ts): the recipe's "Książka, s. N" and the
// fragment Route Handler against the fake provider (tests/e2e/receipt-provider.mjs). Text is made up.

async function signUpWithHousehold(page: Page) {
  await page.goto("/logowanie");
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await page.getByLabel("Imię").fill("Iga testowa");
  await page.getByLabel("Adres e-mail").fill(`cookbook-${randomUUID()}@example.test`);
  await page.getByLabel("Hasło").fill(randomUUID());
  await page.getByRole("button", { name: "Utwórz konto" }).click();
  await expect(page.getByRole("heading", { name: "Na dziś" })).toBeVisible();
  await page.goto("/gospodarstwo");
  await page.getByLabel("Nazwa gospodarstwa").fill("Mieszkanie testowe");
  await page.getByRole("button", { name: "Utwórz gospodarstwo" }).click();
  await expect(page).toHaveURL(/\/\?dom=/);
  return new URL(page.url()).searchParams.get("dom") ?? "";
}

test("przepis pamięta książkę i stronę, a odczyt fragmentu oznacza przepisy, które już są", async ({ page, baseURL }) => {
  const householdId = await signUpWithHousehold(page);

  await test.step("Książka i strona w nowym przepisie, na jego stronie i w edycji", async () => {
    await page.goto(`/przepisy/nowy?dom=${encodeURIComponent(householdId)}`);
    const form = page.getByRole("form", { name: "Nowy przepis" });
    await form.getByLabel("Nazwa przepisu").fill("Zupa z rzepy próbnej");
    await form.getByLabel("Książka").fill("Kuchnia próbna");
    await form.getByLabel("Strona").fill("3");
    await form.getByRole("button", { name: "Zapisz przepis" }).click();
    await expect(page.getByRole("heading", { name: "Zupa z rzepy próbnej" })).toBeVisible();
    await expect(page.getByRole("list", { name: "O przepisie" })).toContainText("Kuchnia próbna, s. 3");

    await page.getByRole("link", { name: "Edytuj" }).click();
    const edit = page.getByRole("form", { name: "Edytuj przepis" });
    await expect(edit.getByLabel("Książka")).toHaveValue("Kuchnia próbna");
    await edit.getByLabel("Strona").fill("0");
    await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(edit.getByText("Podaj stronę od 1 do 10 000 albo zostaw to pole puste.")).toBeVisible();
    await edit.getByLabel("Strona").fill("4");
    await edit.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page.getByRole("list", { name: "O przepisie" })).toContainText("Kuchnia próbna, s. 4");
  });

  await test.step("Fragment książki: przepisy do podglądu, bez zapisu", async () => {
    const pages = [
      { page: 3, text: "Wstęp do rozdziału.\nPRZEPIS: Zupa z rzepy próbnej\n10 dag masła\n2 ząbki czosnku" },
      { page: 4, text: "PRZEPIS: Placki testowe\n3 jajka" },
    ];
    const response = await page.request.post("/przepisy/import/fragment", { data: { householdId, pages }, headers: { origin: baseURL ?? "" } });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const body = await response.json();
    expect(body.recipes.map(({ title, page: recipePage, existing }: { title: string; page: number; existing: { title: string } | null }) =>
      [title, recipePage, existing?.title ?? null])).toEqual([
      ["Zupa z rzepy próbnej", 3, "Zupa z rzepy próbnej"],
      ["Placki testowe", 4, null],
    ]);
    expect(body.recipes[0].ingredients).toMatchObject([
      { name: "masła", quantity: 100, unit: "g", line: "10 dag masła" },
      { name: "ząbki czosnku", quantity: 2, unit: null },
    ]);
    await page.goto(`/przepisy?dom=${encodeURIComponent(householdId)}`);
    await expect(page.getByRole("link", { name: /Placki testowe/ })).toHaveCount(0);
  });

  await test.step("Błąd dostawcy bez szczegółów", async () => {
    const response = await page.request.post("/przepisy/import/fragment", {
      data: { householdId, pages: [{ page: 1, text: "PRZEPIS: BŁĄD" }] }, headers: { origin: baseURL ?? "" },
    });
    expect(response.status()).toBe(502);
    expect(await response.json()).toEqual({
      ok: false, code: "provider", error: "Nie udało się odczytać przepisów z tego fragmentu. Spróbuj ponownie później.",
    });
  });
});

test("odczyt fragmentu przez HTTP wymaga tej samej strony i sesji", async ({ request, baseURL }) => {
  const data = { householdId: "dom", pages: [{ page: 1, text: "PRZEPIS: Zupa" }] };
  expect((await request.post("/przepisy/import/fragment", { data, headers: { origin: "https://zly.example" } })).status()).toBe(403);
  const anonymous = await request.post("/przepisy/import/fragment", { data, headers: { origin: baseURL ?? "" } });
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()["cache-control"]).toBe("no-store");
  expect(await anonymous.json()).toEqual({ ok: false, error: "Sesja wygasła. Zaloguj się ponownie." });
});
