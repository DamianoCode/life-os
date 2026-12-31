import "dotenv/config";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import {
  addShoppingItems, clearCheckedItems, deleteShoppingItem, listShoppingItems, setShoppingItemChecked, updateShoppingItem,
} from "../../src/modules/kitchen/shopping";
import {
  addPantryTextAction, addPantryToShoppingAction, savePantryReviewAction, transferToPantryAction, updatePantryItemAction,
} from "../../src/modules/pantry/actions";
import {
  addPantryItems, adjustPantryProduct, deletePantryItem, listPantryItems, PantryAccessError, PantryConflictError,
  PantryNotFoundError, savePantryReview, updatePantryItem,
} from "../../src/modules/pantry/service";
import { PantryTransferStaleError, transferShoppingToPantry } from "../../src/modules/pantry/transfer";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { email, id: result.response.user.id, headers: new Headers({ cookie }) };
}

async function household(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Spiżarnia testowa", slug: randomUUID() },
  });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

async function queryAsUser(userId: string, query: string, params: unknown[]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query(query, params);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

describe("household pantry access and stock", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;
  let privateItemId: string;
  let privateRevision: number;

  const batches = async (userId: string, name: string) =>
    (await listPantryItems(userId, home)).filter((row) => row.name === name);

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Olek testowy"), account("Gość testowy")]);
    [home, otherHome] = await Promise.all([household(owner), household(stranger)]);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
    await addPantryItems(owner.id, home, [{ name: "Sekretny ryż", quantity: 2, unit: "kg", expiresOn: null }]);
    const [row] = await listPantryItems(owner.id, home);
    privateItemId = row.id;
    privateRevision = row.revision;
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("adds, lists, merges equal batches and keeps different expiries apart", async () => {
    await addPantryItems(member.id, home, [{ name: "Mleko", quantity: 1, unit: "l", expiresOn: "2027-01-10" }]);
    await addPantryItems(owner.id, home, [
      { name: "  mleko ", quantity: 0.5, unit: "l", expiresOn: "2027-01-10" },
      { name: "Mleko", quantity: 2, unit: "l", expiresOn: "2027-02-01" },
    ]);
    const rows = await batches(member.id, "Mleko");
    expect(rows).toMatchObject([
      { quantity: 1.5, unit: "l", location: "lodowka", expiresOn: "2027-01-10", addedByUserId: member.id },
      { quantity: 2, expiresOn: "2027-02-01" },
    ]);
  });

  it("adds parsed text to household stock with one expiry and guessed locations", async () => {
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    vi.mocked(revalidatePath).mockClear();
    const expiresOn = "2028-01-15";
    await expect(addPantryTextAction({}, form({
      householdId: home, text: "mrożony groszek 0,5 kg\nSól himalajska", expiresOn, location: "",
    }))).resolves.toEqual({ notice: "Dodano do zapasów." });
    expect(await batches(owner.id, "mrożony groszek"))
      .toMatchObject([{ quantity: 0.5, unit: "kg", location: "zamrazarka", expiresOn }]);
    expect(await batches(owner.id, "Sól himalajska"))
      .toMatchObject([{ quantity: 1, unit: null, location: "szafka", expiresOn }]);
    expect(revalidatePath).toHaveBeenCalledWith("/zapasy");
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  it("merges a pantry shopping action into the unchecked item and keeps its known quantity", async () => {
    const item = { name: "Mąka orkiszowa", quantity: 2, unit: "kg" } as const;
    await addShoppingItems(owner.id, home, [item]);
    const [checked] = await listShoppingItems(owner.id, home);
    await setShoppingItemChecked(owner.id, checked.id, true);
    await addShoppingItems(owner.id, home, [{ ...item, quantity: 3 }]);
    const [unchecked] = await listShoppingItems(owner.id, home);

    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    vi.mocked(revalidatePath).mockClear();
    const input = form({ householdId: home, name: "maka orkiszowa", unit: "kg" });
    await expect(addPantryToShoppingAction({}, input))
      .resolves.toEqual({ notice: "Dodano „maka orkiszowa” do listy zakupów." });
    expect(await listShoppingItems(owner.id, home)).toMatchObject([
      { id: unchecked.id, name: item.name, quantity: 3, checked: false },
      { id: checked.id, name: item.name, quantity: 2, checked: true },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/zakupy");
    expect(revalidatePath).toHaveBeenCalledWith("/zapasy");
    expect(revalidatePath).toHaveBeenCalledWith("/");

    vi.mocked(headers).mockResolvedValueOnce(stranger.headers);
    vi.mocked(revalidatePath).mockClear();
    await expect(addPantryToShoppingAction({}, input)).resolves.toEqual({ error: "Utracono dostęp do tego gospodarstwa." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("adjusts stock first-expiring first and keeps one zero placeholder without a date", async () => {
    await addPantryItems(owner.id, home, [
      { name: "Jogurt", quantity: 2, unit: "szt", expiresOn: "2027-03-01" },
      { name: "Jogurt", quantity: 3, unit: "szt", expiresOn: "2027-04-01" },
    ]);
    await expect(adjustPantryProduct(member.id, home, { name: "jogurt", unit: "szt", delta: -3 }))
      .resolves.toEqual({ total: 2, shortfall: 0 });
    expect(await batches(owner.id, "Jogurt")).toMatchObject([{ quantity: 2, expiresOn: "2027-04-01" }]);

    await expect(adjustPantryProduct(member.id, home, { name: "Jogurt", unit: "szt", delta: -5 }))
      .resolves.toEqual({ total: 0, shortfall: 3 });
    expect(await batches(owner.id, "Jogurt")).toMatchObject([{ quantity: 0, expiresOn: null }]);

    await expect(adjustPantryProduct(owner.id, home, { name: "Jogurt", unit: "szt", delta: 1.5 }))
      .resolves.toEqual({ total: 1.5, shortfall: 0 });
    expect(await batches(owner.id, "Jogurt")).toMatchObject([{ quantity: 1.5 }]);
  });

  it("deletes extra emptied batches and refuses to adjust an unknown product", async () => {
    await addPantryItems(owner.id, home, [
      { name: "Masło", quantity: 1, unit: "szt", expiresOn: "2027-05-01" },
      { name: "Masło", quantity: 1, unit: "szt", expiresOn: "2027-06-01" },
    ]);
    await adjustPantryProduct(owner.id, home, { name: "Masło", unit: "szt", delta: -2 });
    expect(await batches(owner.id, "Masło")).toMatchObject([{ quantity: 0, expiresOn: null }]);

    await expect(adjustPantryProduct(owner.id, home, { name: "Mrożona pizza", unit: "szt", delta: -1 }))
      .rejects.toBeInstanceOf(PantryNotFoundError);
    await expect(adjustPantryProduct(owner.id, home, { name: "Mrożona pizza", unit: "szt", delta: 2 }))
      .rejects.toBeInstanceOf(PantryNotFoundError);
    expect(await batches(owner.id, "Mrożona pizza")).toEqual([]);
  });

  it("updates and deletes a row, bumping its revision", async () => {
    await addPantryItems(owner.id, home, [{ name: "Herbata", quantity: 20, unit: "szt", expiresOn: null }]);
    const [row] = await batches(owner.id, "Herbata");
    expect(row.revision).toBe(0);
    await expect(updatePantryItem(member.id, row.id, {
      quantity: 10, location: "inne", expiresOn: "2028-01-01", expectedRevision: row.revision,
    })).resolves.toEqual({ revision: 1 });
    expect(await batches(owner.id, "Herbata")).toMatchObject([
      { id: row.id, quantity: 10, unit: "szt", location: "inne", expiresOn: "2028-01-01", revision: 1 },
    ]);
    await updatePantryItem(member.id, row.id, { quantity: 0, location: "inne", expiresOn: "2028-01-01", expectedRevision: 1 });
    expect(await batches(owner.id, "Herbata")).toMatchObject([{ quantity: 0, expiresOn: null, revision: 2 }]);
    await deletePantryItem(member.id, row.id);
    expect(await batches(owner.id, "Herbata")).toEqual([]);
    await expect(deletePantryItem(member.id, row.id)).rejects.toBeInstanceOf(PantryAccessError);
  });

  it("keeps packages of different sizes apart, changes a size and clears it", async () => {
    const rice = { name: "Ryż jaśminowy", unit: "opak", expiresOn: null } as const;
    await addPantryItems(owner.id, home, [{ ...rice, quantity: 2, packageQuantity: 500, packageUnit: "g" }]);
    await addPantryItems(member.id, home, [
      { ...rice, quantity: 1, packageQuantity: 0.5, packageUnit: "kg" }, { ...rice, quantity: 1, packageQuantity: 1, packageUnit: "kg" }, { ...rice, quantity: 4 },
    ]);
    const sizes = async () => (await batches(owner.id, rice.name)).map(({ quantity, packageQuantity, packageUnit }) => [quantity, packageQuantity, packageUnit]).sort();
    expect(await sizes()).toEqual([[1, 1, "kg"], [3, 500, "g"], [4, null, null]]);

    const row = (await batches(owner.id, rice.name)).find(({ quantity }) => quantity === 4)!;
    const change = { quantity: 4, location: row.location, expiresOn: null };
    await updatePantryItem(member.id, row.id, { ...change, packageQuantity: 400, packageUnit: "g", expectedRevision: 0 });
    // Without a word about the size it stays, as when an older page saves the form.
    await updatePantryItem(member.id, row.id, { ...change, expectedRevision: 1 });
    expect(await sizes()).toContainEqual([4, 400, "g"]);
    await updatePantryItem(member.id, row.id, { ...change, packageQuantity: null, packageUnit: null, expectedRevision: 2 });
    expect(await sizes()).toContainEqual([4, null, null]);
    await expect(updatePantryItem(stranger.id, row.id, { ...change, packageQuantity: 1, packageUnit: "g", expectedRevision: 3 })).rejects.toBeInstanceOf(PantryAccessError);
  });

  it("remembers the size when a product runs out and refills it with a new one", async () => {
    const pasta = { name: "Makaron muszelki", unit: "opak", expiresOn: null, quantity: 1 } as const;
    await addPantryItems(owner.id, home, [{ ...pasta, packageQuantity: 500, packageUnit: "g" }]);
    await adjustPantryProduct(member.id, home, { name: pasta.name, unit: "opak", delta: -1 });
    expect(await batches(owner.id, pasta.name)).toMatchObject([{ quantity: 0, packageQuantity: 500, packageUnit: "g" }]);
    await addPantryItems(owner.id, home, [{ ...pasta, packageQuantity: 400, packageUnit: "g" }]);
    expect(await batches(owner.id, pasta.name)).toMatchObject([{ quantity: 1, packageQuantity: 400, packageUnit: "g" }]);
  });

  it("lets PostgreSQL refuse half a size, an empty one and one for litres", async () => {
    const insert = (unit: string, quantity: number | null, packageUnit: string | null) => queryAsUser(owner.id,
      `insert into pantry_items (household_id, name, quantity, unit, package_quantity, package_unit, added_by_user_id)
       values ($1, 'Olej', 1, $2, $3, $4, $5)`, [home, unit, quantity, packageUnit, owner.id]);
    await expect(insert("opak", 1, "l")).resolves.toMatchObject({ rowCount: 1 });
    for (const [unit, quantity, packageUnit] of [["opak", 1, null], ["opak", null, "l"], ["opak", 0, "l"], ["opak", 1, "lyzka"], ["l", 1, "l"]] as const) {
      await expect(insert(unit, quantity, packageUnit)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("reads a package from the quick add and from the edit form", async () => {
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    await expect(addPantryTextAction({}, form({ householdId: home, text: "Bulion warzywny 2 x 1 l", expiresOn: "", location: "" })))
      .resolves.toEqual({ notice: "Dodano do zapasów." });
    const [row] = await batches(owner.id, "Bulion warzywny");
    expect(row).toMatchObject({ quantity: 2, unit: "opak", packageQuantity: 1, packageUnit: "l" });
    const edit = { id: row.id, quantity: "2", location: row.location, expiresOn: "", expectedRevision: "0" };
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    expect((await updatePantryItemAction({}, form({ ...edit, packageQuantity: "750", packageUnit: "" }))).error).toContain("wielkość opakowania z jednostką");
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    await expect(updatePantryItemAction({}, form({ ...edit, packageQuantity: "750", packageUnit: "ml" }))).resolves.toEqual({ notice: "Zapisano zmiany." });
    vi.mocked(headers).mockResolvedValueOnce(member.headers);
    // Somebody else's size comes with the conflict.
    expect((await updatePantryItemAction({}, form(edit))).conflict).toMatchObject({ packageQuantity: 750, packageUnit: "ml", revision: 1 });
  });

  it("rejects a stale update with the current row and a stale review row while saving the rest", async () => {
    await addPantryItems(owner.id, home, [
      { name: "Kasza", quantity: 1, unit: "kg", expiresOn: null },
      { name: "Fasola", quantity: 1, unit: "kg", expiresOn: null },
    ]);
    const [kasza] = await batches(owner.id, "Kasza");
    const [fasola] = await batches(owner.id, "Fasola");
    await adjustPantryProduct(member.id, home, { name: "Kasza", unit: "kg", delta: 1 });

    const update = { quantity: 7, location: "szafka", expiresOn: null, expectedRevision: kasza.revision } as const;
    const error = await updatePantryItem(owner.id, kasza.id, update).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PantryConflictError);
    expect((error as PantryConflictError).current).toMatchObject({ id: kasza.id, quantity: 2, revision: 1 });

    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(updatePantryItemAction({}, form({
      id: kasza.id, quantity: "7", location: "szafka", expiresOn: "", expectedRevision: String(kasza.revision),
    }))).resolves.toEqual({
      error: "Ktoś zmienił tę partię w międzyczasie. Sprawdź nowe wartości i zapisz ponownie.",
      conflict: { id: kasza.id, quantity: 2, packageQuantity: null, packageUnit: null, location: "szafka", expiresOn: null, revision: 1 },
    });

    const requestKey = randomUUID();
    const input = form({
      householdId: home, requestKey, additions: "Fasola 1 kg\nKasza 1 kg\nmrożony szpinak 0,5 kg",
      [`q_${kasza.id}`]: "9", [`orig_${kasza.id}`]: "1", [`rev_${kasza.id}`]: String(kasza.revision),
      [`q_${fasola.id}`]: "4", [`orig_${fasola.id}`]: "1", [`rev_${fasola.id}`]: String(fasola.revision),
    });
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    vi.mocked(revalidatePath).mockClear();
    const result = await savePantryReviewAction({ requestKey }, input);
    expect(result).toEqual({
      error: "Część pozycji zmienił ktoś inny. Sprawdź je i zapisz ponownie.",
      conflicts: [{
        id: kasza.id, name: "Kasza", unit: "kg", mine: 9,
        current: { quantity: 3, revision: 2, location: "szafka", expiresOn: null },
      }],
      requestKey: expect.any(String),
    });
    expect(result.requestKey).not.toBe(requestKey);
    expect(revalidatePath).toHaveBeenCalledWith("/zapasy");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(await batches(owner.id, "Kasza")).toMatchObject([{ quantity: 3, revision: 2 }]);
    expect(await batches(owner.id, "Fasola")).toMatchObject([{ quantity: 5 }]);
    expect(await batches(owner.id, "mrożony szpinak"))
      .toMatchObject([{ quantity: 0.5, location: "zamrazarka", expiresOn: null }]);

    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    const replay = await savePantryReviewAction(result, input);
    expect(replay).toEqual({ notice: "Ten przegląd był już zapisany.", requestKey: expect.any(String) });
    expect(replay.requestKey).not.toBe(requestKey);
    expect(await batches(owner.id, "Kasza")).toMatchObject([{ quantity: 3, revision: 2 }]);
    expect(await batches(owner.id, "Fasola")).toMatchObject([{ quantity: 5 }]);
  });

  it("ignores untouched quantities even if another member changed them", async () => {
    await addPantryItems(owner.id, home, [
      { name: "Płatki", quantity: 1.5, unit: "kg", expiresOn: null },
      { name: "Bułka", quantity: 1, unit: "szt", expiresOn: "2028-01-03" },
    ]);
    const [platki] = await batches(owner.id, "Płatki");
    const [bulka] = await batches(owner.id, "Bułka");
    await adjustPantryProduct(member.id, home, { name: "Płatki", unit: "kg", delta: 1 });
    const requestKey = randomUUID();
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    const result = await savePantryReviewAction({ requestKey }, form({
      householdId: home, requestKey,
      [`q_${platki.id}`]: "1,50", [`orig_${platki.id}`]: "1.5", [`rev_${platki.id}`]: String(platki.revision),
      [`q_${bulka.id}`]: "0", [`orig_${bulka.id}`]: "1", [`rev_${bulka.id}`]: String(bulka.revision),
    }));
    expect(result).toEqual({ notice: "Zapisano przegląd: 1 zmianę.", requestKey: expect.any(String) });
    expect(result.requestKey).not.toBe(requestKey);
    expect(await batches(owner.id, "Płatki")).toMatchObject([{ quantity: 2.5, revision: 1 }]);
    expect(await batches(owner.id, "Bułka")).toMatchObject([{ quantity: 0, expiresOn: null, revision: 1 }]);
  });

  it("saves a concurrent review retry once and keeps one operation across kinds", async () => {
    const item = { name: "Jabłko", quantity: 3, unit: "szt", expiresOn: null } as const;
    await addPantryItems(owner.id, home, [item]);
    const [row] = await batches(owner.id, item.name);
    const requestKey = randomUUID();
    const input = {
      requestKey,
      changes: [{ id: row.id, quantity: 1, expectedRevision: row.revision }],
      additions: [item],
    };
    const results = await Promise.all([
      savePantryReview(owner.id, home, input),
      savePantryReview(member.id, home, input),
    ]);
    expect(results).toEqual(expect.arrayContaining([
      { saved: 2, conflicts: [], replayed: false },
      { saved: 0, conflicts: [], replayed: true },
    ]));
    expect(await batches(owner.id, item.name)).toMatchObject([{ quantity: 4, revision: 2 }]);

    await expect(queryAsUser(owner.id, `
      insert into pantry_operations (request_key, household_id, kind, created_by_user_id)
      values ($1, $2, 'transfer', $3) on conflict (request_key) do nothing returning request_key
    `, [requestKey, home, owner.id])).resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(owner.id, "select kind from pantry_operations where request_key = $1", [requestKey]))
      .resolves.toMatchObject({ rows: [{ kind: "review" }] });
  });

  it("denies reuse of a key from another household without exposing the operation", async () => {
    const requestKey = randomUUID();
    const input = { requestKey, changes: [], additions: [] };
    await expect(savePantryReview(owner.id, home, input))
      .resolves.toEqual({ saved: 0, conflicts: [], replayed: false });
    await expect(queryAsUser(stranger.id, "select kind from pantry_operations where request_key = $1", [requestKey]))
      .resolves.toMatchObject({ rows: [] });
    await expect(savePantryReview(stranger.id, otherHome, {
      ...input, additions: [{ name: "Podwójny wpis", quantity: 1, unit: null, expiresOn: null }],
    })).rejects.toBeInstanceOf(PantryAccessError);
    expect(await listPantryItems(stranger.id, otherHome)).toEqual([]);
  });

  it("only lets the app read or insert operations as a member with their own user ID", async () => {
    const requestKey = randomUUID();
    await savePantryReview(owner.id, home, { requestKey, changes: [], additions: [] });
    await expect(queryAsUser(owner.id, "update pantry_operations set kind = 'transfer' where request_key = $1", [requestKey]))
      .rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(owner.id, "delete from pantry_operations where request_key = $1", [requestKey]))
      .rejects.toMatchObject({ code: "42501" });

    const insert = `
      insert into pantry_operations (request_key, household_id, kind, created_by_user_id) values ($1, $2, $3, $4)
    `;
    await expect(queryAsUser(owner.id, insert, [randomUUID(), home, "review", member.id]))
      .rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(stranger.id, insert, [randomUUID(), home, "review", stranger.id]))
      .rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(owner.id, insert, [randomUUID(), home, "other", owner.id]))
      .rejects.toMatchObject({ code: "23514" });
  });

  it("preserves the form key and rolls back both the edits and the claim on a validation error", async () => {
    const maxItem = { name: "Pestki", quantity: 9_999_999, unit: "g", expiresOn: null } as const;
    await addPantryItems(owner.id, home, [maxItem, { name: "Dynia", quantity: 2, unit: "kg", expiresOn: null }]);
    const [row] = await batches(owner.id, "Dynia");
    const requestKey = randomUUID();
    const input = form({
      householdId: home, requestKey, additions: "Pestki -1 g",
      [`q_${row.id}`]: "1", [`orig_${row.id}`]: "2", [`rev_${row.id}`]: String(row.revision),
    });

    vi.mocked(revalidatePath).mockClear();
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(savePantryReviewAction({ requestKey }, input))
      .resolves.toEqual({ error: expect.any(String), requestKey });
    input.set("additions", "Pestki 2 g");
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(savePantryReviewAction({ requestKey }, input))
      .resolves.toEqual({ error: "Łączna ilość produktu jest za duża.", requestKey });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await batches(owner.id, "Dynia")).toMatchObject([{ quantity: 2, revision: 0 }]);
    expect(await batches(owner.id, "Pestki")).toMatchObject([{ quantity: maxItem.quantity, revision: 0 }]);

    input.set("additions", "");
    vi.mocked(headers).mockResolvedValueOnce(owner.headers);
    await expect(savePantryReviewAction({ requestKey }, input))
      .resolves.toMatchObject({ notice: "Zapisano przegląd: 1 zmianę." });
    expect(await batches(owner.id, "Dynia")).toMatchObject([{ quantity: 1, revision: 1 }]);
  });

  it("reports a review change for a row deleted meanwhile as a conflict without a current row", async () => {
    await addPantryItems(owner.id, home, [{ name: "Groszek", quantity: 1, unit: "opak", expiresOn: null }]);
    const [row] = await batches(owner.id, "Groszek");
    await deletePantryItem(member.id, row.id);
    await expect(savePantryReview(owner.id, home, {
      requestKey: randomUUID(), changes: [{ id: row.id, quantity: 3, expectedRevision: row.revision }], additions: [],
    })).resolves.toEqual({ saved: 0, conflicts: [{ id: row.id, current: null }], replayed: false });
  });

  it("refuses a merge that would exceed the maximum quantity and leaves the stock alone", async () => {
    const item = { name: "Sól morska", quantity: 9_999_999, unit: "g", expiresOn: null } as const;
    await addPantryItems(owner.id, home, [item]);
    await expect(addPantryItems(owner.id, home, [{ ...item, quantity: 1.001 }])).rejects.toMatchObject({ name: "ZodError" });
    expect(await batches(owner.id, "Sól morska")).toMatchObject([{ quantity: 9_999_999 }]);
  });

  it("serialises concurrent additions and concurrent consumption", async () => {
    const add = { name: "Cukier", quantity: 1, unit: "kg", expiresOn: "2029-01-01" } as const;
    await Promise.all([addPantryItems(owner.id, home, [add]), addPantryItems(member.id, home, [add])]);
    expect(await batches(owner.id, "Cukier")).toMatchObject([{ quantity: 2 }]);

    await addPantryItems(owner.id, home, [{ name: "Awokado", quantity: 1, unit: "szt", expiresOn: null }]);
    const results = await Promise.all([
      adjustPantryProduct(owner.id, home, { name: "Awokado", unit: "szt", delta: -1 }),
      adjustPantryProduct(member.id, home, { name: "Awokado", unit: "szt", delta: -1 }),
    ]);
    expect(results.map(({ shortfall }) => shortfall).sort()).toEqual([0, 1]);
    expect(await batches(owner.id, "Awokado")).toMatchObject([{ quantity: 0 }]);
  });

  describe("shopping transfer", () => {
    async function shoppingItem(userId: string, householdId: string, name: string, checked = true) {
      await addShoppingItems(userId, householdId, [{ name, quantity: null, unit: null }]);
      const item = (await listShoppingItems(userId, householdId)).find((row) => row.name === name);
      if (!item) throw new Error("Missing test shopping item");
      if (checked) await setShoppingItemChecked(userId, item.id, true);
      return item.id;
    }

    const selection = (shoppingItemId: string) => ({ shoppingItemId, quantity: 2, unit: null, expiresOn: null });
    const operation = (...shoppingItemIds: string[]) => ({ requestKey: randomUUID(), items: shoppingItemIds.map(selection) });

    it("adds the corrected amount, marks the shopping row, and replays after the row is gone", async () => {
      const name = "Mleko kozie";
      const id = await shoppingItem(owner.id, home, name);
      const { requestKey } = operation(id);
      const input = form({
        householdId: home, requestKey, [`sel_${id}`]: "on", [`q_${id}`]: "0,75",
        [`unit_${id}`]: "l", [`exp_${id}`]: "2028-02-29", [`loc_${id}`]: "",
      });

      vi.mocked(headers).mockResolvedValueOnce(member.headers);
      vi.mocked(revalidatePath).mockClear();
      const result = await transferToPantryAction({ requestKey }, input);
      expect(result).toEqual({ notice: "Przeniesiono 1 pozycję do zapasów.", requestKey: expect.any(String) });
      expect(result.requestKey).not.toBe(requestKey);
      expect(vi.mocked(revalidatePath).mock.calls.flat()).toEqual(["/zakupy", "/zapasy", "/zapasy/przeglad", "/kalendarz", "/"]);
      expect(await batches(owner.id, name)).toMatchObject([
        { quantity: 0.75, unit: "l", expiresOn: "2028-02-29", location: "lodowka", addedByUserId: member.id },
      ]);
      expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({
        id, checked: true, transferredAt: expect.any(Date), quantity: null, unit: null,
      }));
      await expect(queryAsUser(owner.id, "select kind from pantry_operations where request_key = $1", [requestKey]))
        .resolves.toMatchObject({ rows: [{ kind: "transfer" }] });

      const [batch] = await batches(owner.id, name);
      await deleteShoppingItem(owner.id, id);
      vi.mocked(headers).mockResolvedValueOnce(member.headers);
      const replay = await transferToPantryAction(result, input);
      expect(replay).toEqual({ notice: "To przeniesienie było już zapisane.", requestKey: expect.any(String) });
      expect(replay.requestKey).not.toBe(result.requestKey);
      expect(await batches(owner.id, name)).toEqual([batch]);
    });

    it("refuses a transfer whose row changed since the sheet showed it; the same key works after a refresh", async () => {
      const name = "Mleko z paragonu";
      const id = await shoppingItem(owner.id, home, name);
      const seen = (await listShoppingItems(owner.id, home)).find((row) => row.id === id)!.updatedAt.toISOString();
      // Someone changes the row meanwhile (a receipt's amount saved, here a new list amount): a new version.
      await updateShoppingItem(member.id, id, { name, quantity: 2, unit: "szt", aisle: "nabial" });
      const { requestKey } = operation(id);
      const fields = { householdId: home, requestKey, [`sel_${id}`]: "on", [`q_${id}`]: "1", [`unit_${id}`]: "l", [`ver_${id}`]: seen };

      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      const refused = await transferToPantryAction({ requestKey }, form(fields));
      expect(refused).toEqual({
        error: `Ktoś zmienił w międzyczasie: „${name}”. Nic nie przeniesiono. Sprawdź podpowiedzi i przenieś jeszcze raz.`,
        requestKey, stale: [id],
      });
      await expect(transferShoppingToPantry(owner.id, home, { requestKey, items: [{ ...selection(id), version: seen }] }))
        .rejects.toBeInstanceOf(PantryTransferStaleError);
      expect(await batches(owner.id, name)).toEqual([]);
      expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({ id, transferredAt: null }));
      await expect(queryAsUser(owner.id, "select 1 from pantry_operations where request_key = $1", [requestKey])).resolves.toMatchObject({ rowCount: 0 });

      // The sheet now shows the row as it is: the same key transfers it.
      const now = (await listShoppingItems(owner.id, home)).find((row) => row.id === id)!.updatedAt.toISOString();
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      const done = await transferToPantryAction(refused, form({ ...fields, [`q_${id}`]: "2", [`unit_${id}`]: "szt", [`ver_${id}`]: now }));
      expect(done.notice).toBe("Przeniesiono 1 pozycję do zapasów.");
      expect(await batches(owner.id, name)).toMatchObject([{ quantity: 2, unit: "szt" }]);
      // Sent again with the old version: recognised as the same transfer before the version is checked.
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      expect((await transferToPantryAction(refused, form(fields))).notice).toBe("To przeniesienie było już zapisane.");
    });

    it("skips a previously transferred row and merges a new row into an equal batch", async () => {
      const name = "Kakao naturalne";
      const firstId = await shoppingItem(owner.id, home, name);
      const { requestKey, items } = operation(firstId);
      const stock = { quantity: 1.5, unit: "kg", expiresOn: "2029-03-01", location: "inne" } as const;
      await expect(transferShoppingToPantry(owner.id, home, { requestKey, items: [{ ...items[0], ...stock }] }))
        .resolves.toEqual({ added: 1, skipped: 0, replayed: false });
      const [batch] = await batches(owner.id, name);
      // The checked first row does not absorb the new one, so both rows exist side by side.
      const newId = await shoppingItem(owner.id, home, "kakao naturalne");
      const firstTimestamp = (await listShoppingItems(owner.id, home)).find(({ id }) => id === firstId)?.transferredAt;
      await expect(transferShoppingToPantry(member.id, home, {
        requestKey: randomUUID(),
        items: [selection(firstId), { ...selection(newId), ...stock, quantity: 2, location: "szafka" }],
      })).resolves.toEqual({ added: 1, skipped: 1, replayed: false });
      expect(await listShoppingItems(owner.id, home)).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: firstId, transferredAt: firstTimestamp }),
        expect.objectContaining({ id: newId, transferredAt: expect.any(Date) }),
      ]));
      expect(await batches(owner.id, name)).toMatchObject([{ ...stock, id: batch.id, quantity: 3.5, revision: 1 }]);
    });

    it("un-ticking a transferred row makes it transferable again", async () => {
      const name = "Herbata zielona";
      const id = await shoppingItem(owner.id, home, name);
      await transferShoppingToPantry(owner.id, home, operation(id));
      await setShoppingItemChecked(owner.id, id, false);
      expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({ id, transferredAt: null }));
      await setShoppingItemChecked(owner.id, id, true);
      await expect(transferShoppingToPantry(owner.id, home, operation(id)))
        .resolves.toEqual({ added: 1, skipped: 0, replayed: false });
    });

    it("rejects a request key already claimed by another household", async () => {
      const otherId = await shoppingItem(stranger.id, otherHome, "Kawa");
      const input = operation(otherId);
      await transferShoppingToPantry(stranger.id, otherHome, input);
      const id = await shoppingItem(owner.id, home, "Kawa zbożowa");
      await expect(transferShoppingToPantry(owner.id, home, { ...input, items: [selection(id)] }))
        .rejects.toBeInstanceOf(PantryAccessError);
      expect(await batches(owner.id, "Kawa zbożowa")).toEqual([]);
      expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({ id, transferredAt: null }));
    });

    it("rejects unchecked and cross-household rows atomically and allows retry with the same key", async () => {
      const name = "Owsianka";
      const id = await shoppingItem(owner.id, home, name);
      const uncheckedId = await shoppingItem(owner.id, home, "Suszone śliwki", false);
      const secondHome = await household(owner);
      const crossHouseholdId = await shoppingItem(owner.id, secondHome, "Mandarynki");
      const { requestKey } = operation(id);

      for (const invalidId of [uncheckedId, crossHouseholdId]) {
        await expect(transferShoppingToPantry(owner.id, home, { requestKey, items: [selection(id), selection(invalidId)] }))
          .rejects.toBeInstanceOf(PantryAccessError);
        expect(await batches(owner.id, name)).toEqual([]);
        expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({ id, transferredAt: null }));
      }

      await expect(transferShoppingToPantry(owner.id, home, { requestKey, items: [selection(id)] }))
        .resolves.toEqual({ added: 1, skipped: 0, replayed: false });
    });

    it("rolls back a stock overflow and keeps the action key through validation errors", async () => {
      const name = "Otręby";
      await addPantryItems(owner.id, home, [{ name, quantity: 9_999_999, unit: null, expiresOn: null }]);
      const id = await shoppingItem(owner.id, home, name);
      const { requestKey } = operation(id);
      const input = form({ householdId: home, requestKey, [`sel_${id}`]: "on", [`q_${id}`]: "0" });
      vi.mocked(revalidatePath).mockClear();
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      await expect(transferToPantryAction({ requestKey }, input)).resolves.toEqual({ error: expect.any(String), requestKey });
      input.set(`q_${id}`, "1");
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      await expect(transferToPantryAction({ requestKey }, input))
        .resolves.toEqual({ error: "Łączna ilość produktu jest za duża.", requestKey });
      expect(await batches(owner.id, name)).toMatchObject([{ quantity: 9_999_999, revision: 0 }]);
      expect(await listShoppingItems(owner.id, home)).toContainEqual(expect.objectContaining({ id, transferredAt: null }));
      expect(revalidatePath).not.toHaveBeenCalled();

      input.set(`q_${id}`, "0,5");
      vi.mocked(headers).mockResolvedValueOnce(owner.headers);
      await expect(transferToPantryAction({ requestKey }, input)).resolves.toMatchObject({
        notice: "Przeniesiono 1 pozycję do zapasów.",
      });
    });

    it("serialises transfer and clearing the same checked rows without partial stock or a deadlock", async () => {
      const raceHome = await household(owner);
      const ids = await Promise.all([
        shoppingItem(owner.id, raceHome, "Kalafior"), shoppingItem(owner.id, raceHome, "Brokuł"),
      ]);
      const [transfer, clear] = await Promise.allSettled([
        transferShoppingToPantry(owner.id, raceHome, operation(...ids)), clearCheckedItems(owner.id, raceHome),
      ]);

      expect(clear).toEqual({ status: "fulfilled", value: 2 });
      expect(await listShoppingItems(owner.id, raceHome)).toEqual([]);
      const stock = await listPantryItems(owner.id, raceHome);
      if (transfer.status === "fulfilled") {
        expect(transfer.value).toEqual({ added: 2, skipped: 0, replayed: false });
        expect(stock).toMatchObject([{ name: "Brokuł", quantity: 2 }, { name: "Kalafior", quantity: 2 }]);
      } else {
        expect(transfer.reason).toBeInstanceOf(PantryAccessError);
        expect(stock).toEqual([]);
      }
    });
  });

  async function expectDenied(userId: string) {
    const entry = { name: "Sól", quantity: 1, unit: null, expiresOn: null };
    const update = { quantity: 1, location: "szafka", expiresOn: null, expectedRevision: privateRevision } as const;
    await expect(listPantryItems(userId, home)).rejects.toBeInstanceOf(PantryAccessError);
    await expect(addPantryItems(userId, home, [entry])).rejects.toBeInstanceOf(PantryAccessError);
    await expect(adjustPantryProduct(userId, home, { name: "Sekretny ryż", unit: "kg", delta: -1 }))
      .rejects.toBeInstanceOf(PantryAccessError);
    await expect(updatePantryItem(userId, privateItemId, update)).rejects.toBeInstanceOf(PantryAccessError);
    await expect(deletePantryItem(userId, privateItemId)).rejects.toBeInstanceOf(PantryAccessError);
    await expect(savePantryReview(userId, home, { requestKey: randomUUID(), changes: [], additions: [] }))
      .rejects.toBeInstanceOf(PantryAccessError);

    await expect(queryAsUser(userId, "select id from pantry_items where household_id = $1", [home]))
      .resolves.toMatchObject({ rows: [] });
    await expect(queryAsUser(userId, "delete from pantry_items where id = $1", [privateItemId]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userId, "update pantry_items set quantity = 99 where id = $1", [privateItemId]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userId, `
      insert into pantry_items (household_id, name, quantity, added_by_user_id) values ($1, 'Sól', 1, $2)
    `, [home, userId])).rejects.toMatchObject({ code: "42501" });
  }

  it("denies a stranger even with the exact identifiers", async () => {
    await expectDenied(stranger.id);
  });

  it("stops the application role from rewriting ownership columns or forging the author", async () => {
    for (const assignment of ["household_id = $2", "added_by_user_id = $2", "created_at = now() - interval '1 day'"]) {
      const params = assignment.includes("$2") ? [privateItemId, assignment.startsWith("household") ? otherHome : stranger.id] : [privateItemId];
      await expect(queryAsUser(owner.id, `update pantry_items set ${assignment} where id = $1`, params))
        .rejects.toMatchObject({ code: "42501" });
    }
    await expect(queryAsUser(owner.id, `
      insert into pantry_items (household_id, name, quantity, added_by_user_id) values ($1, 'Podróbka', 1, $2)
    `, [home, stranger.id])).rejects.toMatchObject({ code: "42501" });
  });

  it("denies a former member on the next request while their session is still valid", async () => {
    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email } });
    await expect(auth.api.getSession({ headers: member.headers })).resolves.toMatchObject({ user: { id: member.id } });
    await expectDenied(member.id);
    await expect(listPantryItems(owner.id, home)).resolves.not.toHaveLength(0);
  });
});
