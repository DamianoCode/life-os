import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { createRecipe, deleteRecipe, getRecipe, listRecipes } from "../../src/modules/kitchen/recipes";
import { commitMealPlanImportAction, previewMealPlanImportAction } from "../../src/modules/meal-plan/actions";
import { commitMealPlanImport, MealPlanImportValidationError, previewMealPlanImport } from "../../src/modules/meal-plan/import";
import { mealPlanImportMaxBytes } from "../../src/modules/meal-plan/import-format";
import { addMealPlanEntry, listMealPlan, MealPlanAccessError } from "../../src/modules/meal-plan/service";
import example from "../fixtures/jadlospis-przyklad.json";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

async function account(name: string) {
  const result = await auth.api.signUpEmail({
    body: { name, email: `${randomUUID()}@example.test`, password: randomUUID() }, returnHeaders: true,
  });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const organization = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Import jadłospisu", slug: randomUUID() },
  });
  if (!organization) throw new Error("Missing test household");
  return organization.id;
}

function form(fields: Record<string, string | File>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const raw = JSON.stringify(example);
const day = "2026-12-14";
const friday = "2026-12-18";
const weekEnd = "2026-12-20";
const outside = "2026-12-21";
const pumpkin = " ZUPA  KREM Z DYNI ";
const missingMeal = (recipe: string) => JSON.stringify({
  format: example.format, version: example.version, days: [{ date: day, meals: [{ slot: "obiad", recipe }] }],
});

describe("household meal-plan import", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let outsider: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;
  let existingRecipeId: string;

  beforeAll(async () => {
    [owner, outsider] = await Promise.all([account("Planista"), account("Sąsiad")]);
    otherHome = await household(outsider);
    await auth.api.addMember({ body: { organizationId: otherHome, userId: owner.id, role: "member" } });
  }, 20_000);

  beforeEach(async () => {
    home = await household(owner);
    existingRecipeId = await createRecipe(owner.id, home, {
      title: pumpkin, servings: 6, instructions: "", ingredients: [],
    });
  });

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  async function seedEntries() {
    await addMealPlanEntry(owner.id, home, { day, slot: "obiad", title: "Pierwsze danie" });
    await addMealPlanEntry(owner.id, home, { day, slot: "kolacja", title: "Pierwsza kolacja" });
    await addMealPlanEntry(owner.id, home, { day: friday, slot: "obiad", title: "Piątkowe danie" });
    await addMealPlanEntry(owner.id, home, { day: outside, slot: "obiad", title: "Kolejny tydzień" });
  }

  it("previews file recipes, household matches, serving defaults and conflicts", async () => {
    const householdRecipe = await createRecipe(owner.id, home, {
      title: "Żółta zapiekanka", servings: 7, instructions: "", ingredients: [],
    });
    await seedEntries();
    const result = await previewMealPlanImport(owner.id, home, raw);
    if (!result.ok) throw new Error(result.errors.join("\n"));

    expect(result.preview.weeks).toEqual(["2026-W51"]);
    expect(result.preview.conflicts).toEqual([{ date: day, count: 2 }, { date: friday, count: 1 }]);
    expect(result.preview.newRecipes).toEqual([
      { key: "zupa krem z dyni", title: "Zupa krem z dyni", servings: 4, ingredientCount: 4,
        existingMatch: { recipeId: existingRecipeId, title: pumpkin.trim() } },
      { key: "owsianka z jablkiem", title: "Owsianka z jabłkiem", servings: 2, ingredientCount: 4, existingMatch: null },
      { key: "pieczony losos", title: "Pieczony łosoś", servings: 2, ingredientCount: 3, existingMatch: null },
      { key: "makaron z pieczarkami", title: "Makaron z pieczarkami", servings: 3, ingredientCount: 4, existingMatch: null },
    ]);
    expect(result.preview.days[0].meals).toEqual([
      { slot: "sniadanie", title: "Owsianka z jabłkiem", recipe: { kind: "new", key: "owsianka z jablkiem", title: "Owsianka z jabłkiem" }, servings: 2, note: null },
      { slot: "obiad", title: pumpkin.trim(), recipe: { kind: "existing", recipeId: existingRecipeId, title: pumpkin.trim() }, servings: 2, note: null },
      { slot: "obiad", title: "Grzanki z serem", recipe: { kind: "none" }, servings: 2, note: "Upiecz razem z dynią" },
    ]);
    expect(result.preview.days[3].meals[0].servings).toBe(6);
    await expect(previewMealPlanImport(owner.id, home, missingMeal("zolta   ZAPIEKANKA"))).resolves.toMatchObject({
      ok: true, preview: { days: [{ meals: [{ recipe: { kind: "existing", recipeId: householdRecipe }, servings: 7 }] }] },
    });
    await expect(previewMealPlanImport(outsider.id, home, raw)).rejects.toBeInstanceOf(MealPlanAccessError);
  });

  it("appends contiguous positions, saves only selected new recipes and replays without writes", async () => {
    await seedEntries();
    const requestKey = randomUUID();
    const input = { requestKey, raw, mode: "append" as const, createRecipes: ["zupa krem z dyni", "owsianka z jablkiem"] };
    const results = await Promise.all([commitMealPlanImport(owner.id, home, input), commitMealPlanImport(owner.id, home, input)]);
    expect(results).toContainEqual({ replayed: false, created: 1, entries: 10, weeks: ["2026-W51"] });
    expect(results).toContainEqual({ replayed: true, created: 0, entries: 0, weeks: [] });
    const saved = await listMealPlan(owner.id, home, day, weekEnd);
    expect(saved).toHaveLength(13);
    expect(saved.filter((entry) => entry.day === day && entry.slot === "obiad")).toMatchObject([
      { title: "Pierwsze danie", position: 0, recipeId: null },
      { title: pumpkin.trim(), position: 1, recipeId: existingRecipeId, servings: 2 },
      { title: "Grzanki z serem", position: 2, recipeId: null },
    ]);
    expect(saved.find(({ title }) => title === "Makaron z pieczarkami")).toMatchObject({ recipeId: null, servings: 3 });
    expect(saved.find(({ title }) => title === "Pieczony łosoś")).toMatchObject({ recipeId: null, servings: 2 });
    const breakfast = saved.find(({ title }) => title === "Owsianka z jabłkiem");
    if (!breakfast?.recipeId) throw new Error("Missing imported recipe");
    const imported = await getRecipe(owner.id, breakfast.recipeId);
    expect(imported.ingredients).toMatchObject([
      { name: "płatki owsiane", quantity: 100, unit: "g" },
      { name: "mleka", quantity: 300, unit: "ml" },
      { name: "jabłko", note: "starte" },
      { name: "cynamonu", unit: "szczypta" },
    ]);
    expect((await listRecipes(owner.id, home)).map(({ title }) => title).sort())
      .toEqual([pumpkin.trim(), "Owsianka z jabłkiem"].sort());

    await expect(commitMealPlanImport(owner.id, home, { ...input, mode: "replace" })).resolves.toMatchObject({ replayed: true });
    expect(await listMealPlan(owner.id, home, day, weekEnd)).toEqual(saved);
    await expect(commitMealPlanImport(owner.id, otherHome, input)).rejects.toBeInstanceOf(MealPlanAccessError);
  });

  it("replaces all slots on listed dates, including blank days, and preserves entries on other dates", async () => {
    await seedEntries();
    const requestKey = randomUUID();
    await expect(commitMealPlanImport(owner.id, home, { requestKey, raw, mode: "replace", createRecipes: [] }))
      .resolves.toEqual({ replayed: false, created: 0, entries: 10, weeks: ["2026-W51"] });
    const saved = await listMealPlan(owner.id, home, day, outside);
    expect(saved).toHaveLength(11);
    expect(saved.filter((entry) => entry.day === day && entry.slot === "obiad")).toMatchObject([
      { title: pumpkin.trim(), position: 0 }, { title: "Grzanki z serem", position: 1 },
    ]);
    expect(saved.some((entry) => entry.day === friday || (entry.day === day && entry.slot === "kolacja"))).toBe(false);
    expect(saved.at(-1)).toMatchObject({ day: outside, title: "Kolejny tydzień" });
  });

  it("rejects foreign recipes even for a member of both households and rolls back an invalid claim", async () => {
    const foreign = { title: "Sąsiedzka zupa", servings: 4, instructions: "", ingredients: [] };
    await createRecipe(outsider.id, otherHome, foreign);
    const requestKey = randomUUID();
    const payload = missingMeal(foreign.title);
    const errors = [`Dzień ${day}, posiłek 1: brak przepisu „${foreign.title}” w pliku i w książce przepisów.`];
    const input = { requestKey, raw: payload, mode: "append" as const, createRecipes: [] };
    await expect(previewMealPlanImport(owner.id, home, payload)).resolves.toEqual({ ok: false, errors });
    await expect(commitMealPlanImport(owner.id, home, input)).rejects.toMatchObject({ errors });

    const localId = await createRecipe(owner.id, home, foreign);
    await expect(previewMealPlanImport(owner.id, home, payload)).resolves.toMatchObject({ ok: true });
    await deleteRecipe(owner.id, localId);
    await expect(commitMealPlanImport(owner.id, home, input)).rejects.toBeInstanceOf(MealPlanImportValidationError);
    await createRecipe(owner.id, home, foreign);
    await expect(commitMealPlanImport(owner.id, home, input)).resolves.toMatchObject({ replayed: false, entries: 1 });
  });

  it("enforces author binding and read-only request records for household members", async () => {
    const requestKey = randomUUID();
    const insert = (authorId: string) => asUser(owner.id, (tx) => tx.execute(sql`
      insert into meal_plan_imports (request_key, household_id, created_by_user_id)
      values (${requestKey}, ${home}, ${authorId})`));
    await expect(insert(outsider.id)).rejects.toMatchObject({ cause: { code: "42501" } });
    await insert(owner.id);
    await expect(asUser(owner.id, (tx) => tx.execute(sql`
      delete from meal_plan_imports where request_key = ${requestKey}`)))
      .rejects.toMatchObject({ cause: { code: "42501" } });
    const hidden = await asUser(outsider.id, (tx) => tx.execute(sql`
      select request_key from meal_plan_imports where request_key = ${requestKey}`));
    expect(hidden.rows).toEqual([]);
  });

  it("prefers the UTF-8 upload, strips its BOM, and limits both upload and textarea input", async () => {
    const oversizedInputs: Record<string, string | File>[] = [
      { file: new File(["x".repeat(mealPlanImportMaxBytes + 1)], "duzy.json"), json: raw },
      { json: "ą".repeat(mealPlanImportMaxBytes / 2 + 1) },
    ];
    for (const fields of oversizedInputs) {
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      await expect(previewMealPlanImportAction({ requestKey: "" }, form({ householdId: home, ...fields })))
        .resolves.toMatchObject({ requestKey: expect.any(String), errors: ["JSON może mieć najwyżej 256 KB."] });
    }
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(previewMealPlanImportAction({ requestKey: "" }, form({
      householdId: home, file: new File([Uint8Array.of(0xff)], "jadlospis.json"), json: raw,
    }))).resolves.toMatchObject({ errors: ["Nie udało się odczytać pliku w kodowaniu UTF-8."] });

    const file = new File([`\uFEFF${raw}`], "jadlospis.json");
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    const preview = await previewMealPlanImportAction({ requestKey: "" }, form({ householdId: home, file, json: "{" }));
    expect(preview).toMatchObject({ requestKey: expect.any(String), raw, preview: { weeks: ["2026-W51"] } });
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    const second = await previewMealPlanImportAction(preview, form({ householdId: home, file: new File([], ""), json: raw }));
    expect(second).toMatchObject({ raw, preview: { weeks: ["2026-W51"] } });
    expect(second.requestKey).not.toBe(preview.requestKey);
  });

  it("commits form selections, revalidates the three routes and reports replay", async () => {
    const data = form({ householdId: home, requestKey: randomUUID(), raw, mode: "append" });
    data.append("create", "pieczony losos");
    data.append("create", "makaron z pieczarkami");
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(commitMealPlanImportAction({}, data)).resolves.toEqual({
      notice: "Zaimportowano 10 dań z tygodnia 14–20 grudnia 2026.", weeks: ["2026-W51"],
    });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([["/jadlospis"], ["/kalendarz"], ["/przepisy"], ["/"]]);
    const titles = (await listRecipes(owner.id, home)).map(({ title }) => title);
    expect(titles).toEqual(expect.arrayContaining(["Pieczony łosoś", "Makaron z pieczarkami"]));
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(commitMealPlanImportAction({}, data)).resolves.toEqual({ notice: "Ten import był już zapisany." });
  });
});
