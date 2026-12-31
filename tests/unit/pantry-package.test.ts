import { describe, expect, it } from "vitest";
import { amountText, expiringAmount, productAmount, productContents, stockText } from "../../src/app/_pantry/pantry-text";
import { planPantryAdd } from "../../src/modules/pantry/add";
import { groupPantry, type PantryBatch } from "../../src/modules/pantry/group";
import { lastPackages, noPackage, readPackage, samePackage } from "../../src/modules/pantry/package";
import { parsePantryReviewForm, parsePantryTextForm, parsePantryTransferForm, parsePantryUpdateForm } from "../../src/modules/pantry/pantry-form";

const householdId = "dom-1";
const id = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";
const requestKey = "f7cc7655-2817-41e6-baf3-e7c41ac9f42a";
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const g500 = { packageQuantity: 500, packageUnit: "g" } as const;
const kg1 = { packageQuantity: 1, packageUnit: "kg" } as const;

let seq = 0;
const batch = (over: Partial<PantryBatch> = {}): PantryBatch => ({
  id: `b${seq += 1}`, name: "ryż", quantity: 2, unit: "opak", ...noPackage, location: "szafka", expiresOn: null, createdAt: new Date(seq), ...over,
});

describe("quick add", () => {
  const added = (text: string) => parsePantryTextForm(form({ householdId, text })).data?.items
    .map(({ name, quantity, unit, packageQuantity, packageUnit }) => [name, quantity, unit, packageQuantity, packageUnit]);

  it.each([
    ["ryż 2 opak. po 500 g", ["ryż", 2, "opak", 500, "g"]],
    ["2 opak. po 500g ryżu", ["ryżu", 2, "opak", 500, "g"]],
    ["mleko 2 x 1 l", ["mleko", 2, "opak", 1, "l"]],
    ["mleko 2x1l", ["mleko", 2, "opak", 1, "l"]],
    ["2x1 l mleka", ["mleka", 2, "opak", 1, "l"]],
    ["woda 6×1,5 l", ["woda", 6, "opak", 1.5, "l"]],
    ["masło 3 szt. po 20 dag", ["masło", 3, "szt", 200, "g"]],
    ["jajka 1 opak. po 10 szt.", ["jajka", 1, "opak", 10, "szt"]],
    ["ryż 2 po 500 g", ["ryż", 2, "opak", 500, "g"]],
    ["ryż po 1 kg", ["ryż", 1, "opak", 1, "kg"]],
  ])("reads „%s”", (text, expected) => expect(added(text)).toEqual([expected]));

  it.each([
    ["ryż 2 opak.", ["ryż", 2, "opak", undefined, undefined]],
    ["jajka x10", ["jajka", 10, null, undefined, undefined]],
    ["mleko 2 l", ["mleko", 2, "l", undefined, undefined]],
    ["deska 20 x 30 cm", ["deska 20 x 30 cm", 1, null, undefined, undefined]],
  ])("sees no package in „%s”", (text, expected) => expect(added(text)).toEqual([expected]));

  it("reads each line on its own, also in the review", () => {
    expect(added("ryż 2 opak. po 500 g\njajka 10")).toEqual([["ryż", 2, "opak", 500, "g"], ["jajka", 10, null, undefined, undefined]]);
    expect(parsePantryReviewForm(form({ householdId, requestKey, additions: "mleko 2x1l" })).data?.additions)
      .toEqual([{ name: "mleko", quantity: 2, unit: "opak", expiresOn: null, packageQuantity: 1, packageUnit: "l" }]);
  });

  it.each(["ryż 2 opak. po 0 g", "mleko 2 x 0 l", "mleko 2 l po 500 ml", "2 x 1 l", "0 x 1 l mleka"])("refuses „%s”", (text) => expect(added(text)).toBeUndefined());

  it("reads a long line in no time", () => {
    const started = performance.now();
    for (const text of ["1".repeat(4000), "2 x ".repeat(1000), "po 1 ".repeat(800), "1,1".repeat(1300)]) readPackage(text);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("forms", () => {
  const edit = { id, quantity: "2", location: "szafka", expiresOn: "", expectedRevision: "0" };

  it("reads, clears and leaves the size alone", () => {
    expect(parsePantryUpdateForm(form({ ...edit, packageQuantity: "0,5", packageUnit: "kg" })).data).toMatchObject({ packageQuantity: 0.5, packageUnit: "kg" });
    expect(parsePantryUpdateForm(form({ ...edit, packageQuantity: " ", packageUnit: "kg" })).data).toMatchObject(noPackage);
    expect(parsePantryUpdateForm(form(edit)).data).not.toHaveProperty("packageQuantity");
  });

  it.each([["500", ""], ["0", "g"], ["-1", "g"], ["500", "lyzka"], ["dużo", "g"]])("refuses %j %j", (packageQuantity, packageUnit) => {
    expect(parsePantryUpdateForm(form({ ...edit, packageQuantity, packageUnit })).success).toBe(false);
  });

  it("moves packages from the list, and forgets their size for kilograms", () => {
    const fields = { householdId, requestKey, [`sel_${id}`]: "on", [`q_${id}`]: "2", [`pq_${id}`]: "500", [`pu_${id}`]: "g" };
    expect(parsePantryTransferForm(form({ ...fields, [`unit_${id}`]: "opak" })).data?.items[0]).toMatchObject({ quantity: 2, unit: "opak", ...g500 });
    expect(parsePantryTransferForm(form({ ...fields, [`unit_${id}`]: "kg" })).data?.items[0]).not.toHaveProperty("packageQuantity");
    expect(parsePantryTransferForm(form({ ...fields, [`unit_${id}`]: "opak", [`pu_${id}`]: "" })).success).toBe(false);
  });
});

describe("batches of different sizes", () => {
  const add = (existing: PantryBatch[], size: object) => planPantryAdd(existing, [{ name: "Ryż", quantity: 1, unit: "opak", expiresOn: null, ...size }]);

  it("never become one", () => {
    const small = batch({ id: "small", ...g500 });
    expect(add([small], g500)).toEqual({ updates: [{ id: "small", quantity: 3 }], inserts: [] });
    expect(add([small], { packageQuantity: 0.5, packageUnit: "kg" }).updates).toHaveLength(1);
    for (const other of [kg1, {}]) expect(add([small], other)).toMatchObject({ updates: [], inserts: [{ name: "Ryż", quantity: 1 }] });
    expect(add([batch()], g500).inserts).toMatchObject([g500]);
  });

  it("refill an emptied product with the new size", () => {
    expect(add([batch({ id: "z", quantity: 0, ...g500 })], kg1).updates).toEqual([{ id: "z", quantity: 1, expiresOn: null, ...kg1 }]);
    expect(add([batch({ id: "z", quantity: 0, ...g500 })], {}).updates).toEqual([{ id: "z", quantity: 1, expiresOn: null, ...noPackage }]);
  });

  it("compare by what they hold", () => {
    expect(samePackage({ packageQuantity: 1, packageUnit: "l" }, { packageQuantity: 1000, packageUnit: "ml" })).toBe(true);
    expect(samePackage(kg1, { packageQuantity: 1, packageUnit: "l" })).toBe(false);
  });
});

it("remembers the size a product had last", () => {
  const known = lastPackages([
    { name: "Ryż", ...kg1, updatedAt: new Date(2) }, { name: "ryż", ...g500, updatedAt: new Date(3) }, { name: "ryżu", ...noPackage, updatedAt: new Date(4) },
  ]);
  expect([...known.values()]).toEqual([{ quantity: 500, unit: "g" }]);
});

describe("in words", () => {
  const product = (...batches: PantryBatch[]) => groupPantry(batches, "2026-12-31")[0];

  it("says how many, how big and how much together", () => {
    expect(amountText(2, "opak", g500)).toBe("2 opak. po 500 g");
    expect([productAmount(product(batch(g500))), productContents(product(batch(g500)))]).toEqual(["2 opak. po 500 g", "1 kg"]);
    const mixed = product(batch(g500), batch({ quantity: 1, ...kg1 }));
    expect([productAmount(mixed), productContents(mixed)]).toEqual(["3 opak.", "2 kg"]);
  });

  it("adds nothing it does not know or has already said", () => {
    expect(productContents(product(batch({ quantity: 1, ...g500 })))).toBeNull();
    expect(productContents(product(batch(g500), batch()))).toBeNull();
    expect(productContents(product(batch(g500), batch({ packageQuantity: 1, packageUnit: "l" })))).toBeNull();
    expect([productAmount(product(batch())), productContents(product(batch()))]).toEqual(["2 opak.", null]);
    expect(productAmount(product(batch({ quantity: 0, ...g500 })))).toBe("0 opak.");
  });

  it("names the packages that go off first", () => {
    expect(expiringAmount(product(batch({ expiresOn: "2027-01-02", quantity: 1, ...g500 }), batch(kg1)))).toBe("1 opak. po 500 g");
  });

  it("lists all there is of one product", () => {
    expect(stockText([batch(g500), batch({ unit: "kg", quantity: 1 }), batch({ unit: "g", quantity: 200 }), batch({ quantity: 0 }), batch({ quantity: 1, ...g500 })]))
      .toBe("3 opak. po 500 g, 1,2 kg");
  });
});
