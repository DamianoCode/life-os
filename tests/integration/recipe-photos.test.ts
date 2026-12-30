import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { recipePhotos } from "../../src/db/kitchen-schema";
import { RowLimitError, rowLimits } from "../../src/db/row-limit";
import { authDb } from "../../src/lib/auth";
import type { RecipePhoto } from "../../src/modules/kitchen/photo/form";
import { photoLimits } from "../../src/modules/kitchen/photo/limits";
import { addRecipePhoto, readRecipePhoto } from "../../src/modules/kitchen/photo/service";
import { createRecipe, deleteRecipe, getRecipe, KitchenAccessError, listRecipes, listRecipesWithIngredients, updateRecipe } from "../../src/modules/kitchen/recipes";
import { addMealPlanEntry, listMealPlan } from "../../src/modules/meal-plan/service";
import { buildAccountExport } from "../fixtures/account-export";
import { household, join, leave, person, queryAs, today, type Person } from "../fixtures/full-home";
import { gpsExif, jpegSegment, photoForm, syntheticJpeg, syntheticPhoto } from "../fixtures/photo";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));

const { createRecipeAction, updateRecipeAction, addRecipePhotoAction } = await import("../../src/modules/kitchen/actions");
const { GET } = await import("../../src/app/przepisy/zdjecie/[id]/[size]/route");

vi.setConfig({ testTimeout: 30_000 });

let ola: Person;
let jan: Person;
let obca: Person;
let home: string;
let otherHome: string;
beforeAll(async () => {
  [ola, jan, obca] = await Promise.all([person("Ola"), person("Jan"), person("Obca")]);
  [home, otherHome] = await Promise.all([household(ola, "Dom ze zdjęciami"), household(obca, "Obcy dom")]);
  await join(home, jan.id);
});
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

const recipe = (title = "Zupa") => ({ title, servings: 2, instructions: "Gotuj.", ingredients: [{ name: "por", quantity: 1, unit: "szt" as const }] });
const set = (photo: RecipePhoto = syntheticPhoto()) => ({ kind: "set" as const, photo });
const photoOf = async (id: string, who = ola) => (await getRecipe(who.id, id)).photo;
const usedBytes = async (householdId: string, who = ola) =>
  Number((await queryAs<{ used: string }>(who.id, "select coalesce(sum(bytes), 0) as used from recipe_photos where household_id = $1", [householdId])).rows[0].used);

function form(fields: Record<string, string | File>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
const typed = { title: "Z formularza", servings: "2", instructions: "", ingredientsText: "sól" };
const redirected = async (call: Promise<unknown>) => {
  const error = await call.then((state) => new Error(`No redirect: ${JSON.stringify(state)}`), (thrown: Error) => thrown);
  const id = /^REDIRECT \/przepisy\/([0-9a-f-]{36})/.exec(error.message)?.[1];
  if (!id) throw error;
  return id;
};

describe("a recipe's photo", () => {
  it("is named by id in every list, and only the photo route reads its bytes", async () => {
    const photo = syntheticPhoto({ width: 900, height: 1200 });
    const [id, plain] = [await createRecipe(ola.id, home, recipe("Ze zdjęciem"), set(photo)), await createRecipe(ola.id, home, recipe("Bez zdjęcia"))];
    for (const recipeId of [id, plain]) await addMealPlanEntry(ola.id, home, { day: today, slot: "obiad", recipeId });
    const saved = await photoOf(id);
    expect(saved).toEqual({ id: expect.any(String), width: 900, height: 1200 });
    expect(await photoOf(plain)).toBeNull();
    const lists = [await listRecipes(jan.id, home), await listRecipesWithIngredients(jan.id, home), await listMealPlan(jan.id, home, today, today)];
    for (const list of lists) {
      expect(list.map((row) => row.photoId).filter(Boolean)).toEqual([saved!.id]);
      expect(JSON.stringify(list)).not.toMatch(/"Buffer"/);
    }
    expect((await readRecipePhoto(jan.id, saved!.id, "duze"))!.equals(photo.photo)).toBe(true);
    expect((await readRecipePhoto(jan.id, saved!.id, "male"))!.equals(photo.thumbnail)).toBe(true);
  });

  it("gets a new id when replaced, stays when not touched, and goes with removal and with the recipe", async () => {
    const id = await createRecipe(ola.id, home, recipe(), set());
    const first = await photoOf(id);
    await updateRecipe(jan.id, id, recipe("Zupa zmieniona"));
    expect(await photoOf(id)).toEqual(first);
    await updateRecipe(jan.id, id, recipe(), set());
    const second = await photoOf(id);
    expect(second!.id).not.toBe(first!.id);
    expect(await readRecipePhoto(ola.id, first!.id, "duze")).toBeNull();
    await updateRecipe(ola.id, id, recipe(), { kind: "remove" });
    expect(await photoOf(id)).toBeNull();
    await updateRecipe(ola.id, id, recipe(), set());
    await deleteRecipe(ola.id, id);
    expect((await queryAs(ola.id, "select 1 from recipe_photos where recipe_id = $1", [id])).rowCount).toBe(0);
  });

  it("changed by two people at once ends as one of theirs, without an error", async () => {
    const id = await createRecipe(ola.id, home, recipe(), set());
    const photos = Array.from({ length: 6 }, () => syntheticPhoto());
    await Promise.all(photos.map((photo, index) => updateRecipe(index % 2 ? ola.id : jan.id, id, recipe(), set(photo))));
    const kept = await readRecipePhoto(ola.id, (await photoOf(id))!.id, "duze");
    expect(photos.some(({ photo }) => photo.equals(kept!))).toBe(true);
  });

  it("added from the recipe's page never replaces one somebody has just added", async () => {
    const id = await createRecipe(ola.id, home, recipe());
    const added = await Promise.all([ola, jan, ola].map((who) => addRecipePhoto(who.id, id, home, syntheticPhoto())));
    expect(added.filter(Boolean)).toHaveLength(1);
    // The same photo sent again after a lost answer is a success, not somebody else's photo.
    const [again, photo] = [await createRecipe(ola.id, home, recipe()), syntheticPhoto()];
    for (let attempt = 0; attempt < 2; attempt++) expect(await addRecipePhoto(ola.id, again, home, photo)).toBe(true);
  });
});

describe("who gets to a photo", () => {
  it("only the household's members, and former ones no longer", async () => {
    const id = await createRecipe(ola.id, home, recipe(), set());
    const { id: photoId } = (await photoOf(id))!;
    const ewa = await person("Ewa");
    await join(home, ewa.id);
    expect(await readRecipePhoto(ewa.id, photoId, "male")).not.toBeNull();
    await leave(home, ewa.id);
    for (const stranger of [ewa, obca]) {
      expect(await readRecipePhoto(stranger.id, photoId, "male")).toBeNull();
      await expect(addRecipePhoto(stranger.id, id, home, syntheticPhoto())).rejects.toThrow(KitchenAccessError);
      await expect(updateRecipe(stranger.id, id, recipe(), set())).rejects.toThrow(KitchenAccessError);
      await expect(updateRecipe(stranger.id, id, recipe(), { kind: "remove" })).rejects.toThrow(KitchenAccessError);
      expect((await queryAs(stranger.id, "delete from recipe_photos where recipe_id = $1", [id])).rowCount).toBe(0);
    }
    expect((await photoOf(id))!.id).toBe(photoId);
  });

  it("the route answers a member, and gives everyone else what it gives for an unknown photo", async () => {
    const photo = syntheticPhoto();
    const { id: photoId } = (await photoOf(await createRecipe(ola.id, home, recipe(), set(photo))))!;
    const ask = async (who: Person | null, id = photoId, size = "duze") => {
      const response = await GET(new Request(`http://localhost:3000/przepisy/zdjecie/${id}/${size}`, { headers: who?.headers }), { params: Promise.resolve({ id, size }) });
      return { status: response.status, headers: [...response.headers], body: Buffer.from(await response.arrayBuffer()) };
    };
    const own = await ask(jan);
    expect(own.status).toBe(200);
    expect(own.body.equals(photo.photo)).toBe(true);
    expect((await ask(jan, photoId, "male")).body.equals(photo.thumbnail)).toBe(true);
    const unknown = await ask(jan, randomUUID());
    expect(unknown.status).toBe(404);
    for (const who of [obca, null]) expect(await ask(who)).toEqual(unknown);
  });

  it("the database holds a photo in its recipe's household and never changes one", async () => {
    const id = await createRecipe(ola.id, home, recipe());
    // Ola belongs to both homes, so only the key can say that the recipe is not from the other one.
    await join(otherHome, ola.id);
    const row = { ...syntheticPhoto(), recipeId: id };
    const cause = (error: { cause?: { code?: string } }) => error.cause?.code;
    expect(await asUser(ola.id, (tx) => tx.insert(recipePhotos).values({ ...row, householdId: otherHome })).catch(cause)).toBe("23503");
    await leave(otherHome, ola.id);
    await asUser(ola.id, (tx) => tx.insert(recipePhotos).values({ ...row, householdId: home }));
    expect(await asUser(ola.id, (tx) => tx.update(recipePhotos).set({ width: 1 }).where(eq(recipePhotos.recipeId, id))).catch(cause)).toBe("42501");
  });

  it("the database refuses sizes and dimensions over the limits", async () => {
    const id = await createRecipe(ola.id, home, recipe());
    const { photo, thumbnail } = photoLimits;
    const wrong: Partial<RecipePhoto>[] = [
      { photo: Buffer.alloc(photo.maxBytes + 1) }, { thumbnail: Buffer.alloc(thumbnail.maxBytes + 1) }, { photo: Buffer.alloc(0) }, { width: photo.maxSide + 1 }, { height: 0 },
    ];
    for (const part of wrong) {
      const code = await asUser(ola.id, (tx) => tx.insert(recipePhotos).values({ ...syntheticPhoto(), ...part, recipeId: id, householdId: home })).then(() => "saved", (error) => error.cause?.code);
      expect(code, JSON.stringify(Object.keys(part))).toBe("23514");
    }
  });
});

describe(`${photoLimits.householdBytes / 1024 / 1024} MB of photos per household`, () => {
  const largest = photoLimits.photo.maxBytes + photoLimits.thumbnail.maxBytes;
  const big = () => syntheticPhoto({ size: photoLimits.photo.maxBytes, thumbnailSize: photoLimits.thumbnail.maxBytes });

  /** Fills a new household with photos made by the database, leaving `left` bytes. Returns the home and its recipes. */
  async function almostFull(name: string, left: number) {
    const full = await household(ola, name);
    await join(full, jan.id);
    const count = Math.ceil((photoLimits.householdBytes - left) / largest);
    await asUser(ola.id, async (tx) => {
      await tx.execute(sql`insert into recipes (household_id, title, servings, instructions, created_by_user_id)
        select ${full}, 'Zapas ' || lpad(n::text, 4, '0'), 2, '', ${ola.id} from generate_series(1, ${count}::int) as n`);
      // The last one takes only what is needed to leave exactly `left`.
      await tx.execute(sql`insert into recipe_photos (recipe_id, household_id, photo, thumbnail, width, height)
        select id, household_id, convert_to(repeat('x', case when n < ${count}::int then ${photoLimits.photo.maxBytes}::int
            else (${photoLimits.householdBytes - left}::int - ${(count - 1) * largest}::int) - 1 end), 'UTF8'),
          convert_to(repeat('x', case when n < ${count}::int then ${photoLimits.thumbnail.maxBytes}::int else 1 end), 'UTF8'), 4, 3
        from (select *, row_number() over (order by title)::int as n from recipes where household_id = ${full}) as r`);
    });
    expect(await usedBytes(full)).toBe(photoLimits.householdBytes - left);
    return full;
  }

  it("holds for parallel saves by two people, each of them whole or not at all", async () => {
    const full = await almostFull("Dom pełen zdjęć", 2 * largest + 10);
    const before = (await listRecipes(ola.id, full)).length;
    const results = await Promise.allSettled(Array.from({ length: 5 }, (_, index) => createRecipe(index % 2 ? ola.id : jan.id, full, recipe(`Nowy ${index}`), set(big()))));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
    for (const result of results) if (result.status === "rejected") expect(result.reason).toBeInstanceOf(RowLimitError);
    expect(await usedBytes(full)).toBe(photoLimits.householdBytes - 10);
    // The recipe of a refused photo is not left behind without it.
    expect(await listRecipes(ola.id, full)).toHaveLength(before + 2);
  });

  it("counts a replaced photo once, refuses a larger one in its place and then keeps the old one", async () => {
    const full = await almostFull("Dom z wymianą", 0);
    const recipes = await listRecipes(ola.id, full);
    const [first, last] = [recipes[0], recipes.at(-1)!];
    await updateRecipe(ola.id, first.id, recipe("Wymienione"), set(big()));
    expect(await usedBytes(full)).toBe(photoLimits.householdBytes);
    const { photoId } = last;
    await expect(updateRecipe(ola.id, last.id, recipe("Za duże"), set(big()))).rejects.toThrow(rowLimits.recipe_photos.message);
    expect(await getRecipe(ola.id, last.id)).toMatchObject({ title: last.title, photo: { id: photoId } });

    request.headers = ola.headers;
    const limit = { error: rowLimits.recipe_photos.message };
    expect(limit.error).toContain("200 MB");
    expect(await createRecipeAction({}, form({ ...typed, ...photoForm(), householdId: full }))).toEqual(limit);
    expect(await updateRecipeAction({}, form({ ...typed, ...photoForm(syntheticJpeg({ size: 400_000 })), householdId: full, id: last.id }))).toEqual(limit);
    const bare = await createRecipe(ola.id, full, recipe("Bez zdjęcia"));
    expect(await addRecipePhotoAction({}, form({ ...photoForm(), householdId: full, id: bare }))).toEqual(limit);
    // Removing makes room, and another household has its own.
    await updateRecipe(ola.id, first.id, recipe(), { kind: "remove" });
    expect(await addRecipePhotoAction({}, form({ ...photoForm(), householdId: full, id: bare }))).toMatchObject({ notice: expect.any(String) });
    await createRecipe(ola.id, home, recipe(), set(big()));
  });

  it("holds against older snapshots and against a person switched off in the middle of the insert", async () => {
    const full = await almostFull("Dom z obejściem", largest + 10);
    const ids = await Promise.all(["A", "B", "C"].map((title) => createRecipe(ola.id, full, recipe(title))));
    const row = (id: string) => ({ ...big(), recipeId: id, householdId: full });
    const code = (error: { cause?: { code?: string } }) => error.cause?.code;
    for (const isolationLevel of ["repeatable read", "serializable"] as const) {
      expect(await asUser(ola.id, (tx) => tx.insert(recipePhotos).values(row(ids[0])), { isolationLevel }).then(() => "saved", code), isolationLevel).toBe("0A000");
    }
    // Room for one; the second one hides every row from the sum.
    await asUser(ola.id, (tx) => tx.insert(recipePhotos).values(row(ids[0])));
    const { photo, thumbnail } = big();
    await expect(asUser(ola.id, (tx) => tx.execute(sql`insert into recipe_photos (recipe_id, household_id, photo, thumbnail, width, height)
      values (${ids[1]}, ${full}, ${photo}, ${thumbnail}, 4, 3) returning set_config('life_os.user_id', '', true)`))).rejects.toThrow(RowLimitError);
    expect(await usedBytes(full)).toBe(photoLimits.householdBytes - 10);
  });

  it("is counted without reading the pictures", async () => {
    const full = await almostFull("Dom do liczenia", 1);
    const { rows } = await queryAs<{ "QUERY PLAN": [{ Plan: Record<string, number> }] }>(ola.id,
      `explain (analyze, buffers, format json) select sum(bytes) from recipe_photos where household_id = '${full}'`);
    const { Plan } = rows[0]["QUERY PLAN"][0];
    // 200 MB are over 25 000 pages of 8 KB; the rows without the pictures and the check of membership take a few.
    expect(Plan["Shared Hit Blocks"] + Plan["Shared Read Blocks"]).toBeLessThan(200);
  });
});

describe("the recipe form", () => {
  it("saves the recipe and its photo together, cleaned of the camera's data", async () => {
    request.headers = ola.headers;
    const plain = syntheticJpeg({ size: 2000 });
    const dirty = Buffer.concat([plain.subarray(0, 2), jpegSegment(0xe1, gpsExif()), plain.subarray(2)]);
    const id = await redirected(createRecipeAction({}, form({ ...typed, ...photoForm(dirty), householdId: home })));
    const photo = await photoOf(id);
    expect((await readRecipePhoto(ola.id, photo!.id, "duze"))!.equals(plain)).toBe(true);

    // An edit without a word about the photo (JavaScript off) and one that says "keep".
    for (const fields of [{}, { photoChange: "keep" }] as Record<string, string>[]) {
      await redirected(updateRecipeAction({}, form({ ...typed, ...fields, householdId: home, id })));
      expect(await photoOf(id)).toEqual(photo);
    }
    await redirected(updateRecipeAction({}, form({ ...typed, photoChange: "remove", householdId: home, id })));
    expect(await photoOf(id)).toBeNull();
  });

  it("saves nothing when the photo or a field is wrong, and names both", async () => {
    request.headers = ola.headers;
    const count = async () => (await listRecipes(ola.id, home)).length;
    const before = await count();
    const wrong = await createRecipeAction({}, form({ ...typed, ...photoForm(Buffer.from("<html>")), title: "", householdId: home }));
    expect(wrong).toMatchObject({ error: expect.any(String), fieldErrors: { title: expect.any(String), photo: expect.any(String) } });
    expect((await createRecipeAction({}, form({ ...typed, ...photoForm(syntheticJpeg().subarray(0, -9)), householdId: home }))).fieldErrors).toEqual({ photo: expect.any(String) });
    expect(await count()).toBe(before);
    const id = await createRecipe(ola.id, home, recipe());
    expect(await addRecipePhotoAction({}, form({ id, householdId: home }))).toMatchObject({ error: expect.any(String) });
    expect(await addRecipePhotoAction({}, form({ ...photoForm(), id, householdId: otherHome }))).toMatchObject({ error: expect.any(String) });
    expect(await photoOf(id)).toBeNull();
    expect(await addRecipePhotoAction({}, form({ ...photoForm(), id, householdId: home }))).toEqual({ notice: expect.any(String) });
    expect(await addRecipePhotoAction({}, form({ ...photoForm(), id, householdId: home }))).toMatchObject({ error: expect.stringContaining("Ktoś") });
  });
});

describe("one form, one recipe", () => {
  const own = (who: Person, householdId: string, id: string) =>
    queryAs<{ title: string }>(who.id, "select title from recipes where household_id = $1 and id = $2", [householdId, id]).then(({ rows }) => rows);
  const send = (who: Person, fields: Record<string, string | File>) => {
    request.headers = who.headers;
    return createRecipeAction({}, form({ ...typed, householdId: home, ...fields }));
  };

  it("sent again after a lost answer writes nothing and leads to the recipe already saved", async () => {
    const newId = randomUUID();
    expect(await redirected(send(ola, { newId, ...photoForm() }))).toBe(newId);
    const saved = await getRecipe(ola.id, newId);
    const again = await send(ola, { newId, title: "Poprawiony", photoChange: "keep" });
    expect(again).toEqual({ notice: expect.stringContaining("poprzednim razem"), link: { href: expect.stringContaining(`/przepisy/${newId}`), label: expect.any(String) } });
    expect(await getRecipe(ola.id, newId)).toEqual(saved);
  });

  it("sent several times at once makes one recipe", async () => {
    const newId = randomUUID();
    const before = (await listRecipes(ola.id, home)).length;
    const outcomes = await Promise.all(Array.from({ length: 5 }, () => send(ola, { newId, ...photoForm() }).then((state) => state.notice ? "before" : JSON.stringify(state), (error: Error) => error.message.slice(0, 8))));
    expect(outcomes.sort()).toEqual(["REDIRECT", "before", "before", "before", "before"].sort());
    expect(await listRecipes(ola.id, home)).toHaveLength(before + 1);
  });

  it("with an id of somebody else's recipe is refused with the same words, whoever's it is", async () => {
    const [partners, foreign, elsewhere] = [
      await createRecipe(jan.id, home, recipe("Jana")), await createRecipe(obca.id, otherHome, recipe("Obcy")),
      await createRecipe(ola.id, await household(ola, "Drugi dom Oli"), recipe("W drugim domu")),
    ];
    const answers = await Promise.all([partners, foreign, elsewhere, "nie-uuid"].map((newId) => send(ola, { newId })));
    for (const answer of answers) expect(answer).toEqual({ error: expect.stringContaining("Nie udało się zapisać przepisu.") });
    expect(new Set(answers.map(({ error }) => error)).size).toBe(1);
    expect(await own(jan, home, partners)).toEqual([{ title: "Jana" }]);
    expect(await own(obca, otherHome, foreign)).toEqual([{ title: "Obcy" }]);
  });

  it("without the field works as before", async () => {
    expect(await redirected(send(ola, {}))).not.toBe(await redirected(send(ola, {})));
  });
});

it("signed out: the three saves say so with a way to sign in beside, and save nothing", async () => {
  const id = await createRecipe(ola.id, home, recipe());
  const before = (await listRecipes(ola.id, home)).length;
  request.headers = new Headers();
  for (const [action, fields] of [[createRecipeAction, {}], [updateRecipeAction, { id }], [addRecipePhotoAction, { id, ...photoForm() }]] as const) {
    expect(await action({}, form({ ...typed, ...fields, householdId: home }))).toEqual({
      error: expect.stringContaining("Sesja wygasła"), link: { href: "/logowanie", label: expect.any(String), newTab: true },
    });
  }
  expect(await listRecipes(ola.id, home)).toHaveLength(before);
  expect((await getRecipe(ola.id, id)).title).toBe("Zupa");
});

it("the export holds each photo with its recipe, and nobody else's", async () => {
  const own = await household(jan, "Dom eksportu");
  const photo = syntheticPhoto({ width: 1000, height: 750 });
  await createRecipe(jan.id, own, recipe("Ze zdjęciem"), set(photo));
  await createRecipe(jan.id, own, recipe("Bez zdjęcia"));
  const foreign = syntheticPhoto();
  await createRecipe(obca.id, otherHome, recipe(), set(foreign));
  const data = await buildAccountExport(jan, [{ id: own, name: "Dom eksportu" }, { id: otherHome, name: "Obcy dom" }]);
  expect(data.households).toHaveLength(1);
  const [plain, pictured] = data.households[0].recipes;
  expect(plain.photo).toBeNull();
  expect(pictured.photo).toEqual({ mediaType: "image/jpeg", width: 1000, height: 750, base64: expect.any(String) });
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  expect(hash(Buffer.from(pictured.photo!.base64, "base64"))).toBe(hash(photo.photo));
  expect(JSON.stringify(data)).not.toContain(foreign.photo.toString("base64"));
});
