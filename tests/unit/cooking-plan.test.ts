import { describe, expect, it } from "vitest";
import { planCooking, planPantryUse, planUndo, type CookingIngredient, type RowChoice, type TakenBatch } from "../../src/modules/cooking/plan";
import type { PantryBatch } from "../../src/modules/pantry/group";
import { sortBatchesFefo } from "../../src/modules/pantry/group";

let made = 0;
const batch = (name: string, quantity: number, unit: PantryBatch["unit"], extra: Partial<PantryBatch> = {}): PantryBatch => ({
  id: `b${++made}`, name, quantity, unit, packageQuantity: null, packageUnit: null, location: "szafka", expiresOn: null, createdAt: new Date(made), ...extra,
});
const half = { packageQuantity: 500, packageUnit: "g" } as const;
const need = (name: string, quantity: number | null, unit: CookingIngredient["unit"], extra: Partial<CookingIngredient> = {}): CookingIngredient =>
  ({ id: name, name, shoppingName: null, quantity, unit, usuallyAtHome: false, ...extra });
const plan = (ingredients: CookingIngredient[], batches: PantryBatch[], options: {
  servings?: number; choices?: Record<string, RowChoice>; sizes?: Record<string, { quantity: number; unit: "g" | "ml" | "szt" }>;
} = {}) => planCooking({
  ingredients, recipeServings: 2, servings: options.servings ?? 2, batches: sortBatchesFefo(batches),
  choices: new Map(Object.entries(options.choices ?? {})), sizes: new Map(Object.entries(options.sizes ?? {})),
});
const remember = (taken: ReturnType<typeof plan>["taken"]): TakenBatch[] =>
  taken.map(({ batch: { id, name, unit, packageQuantity, packageUnit, expiresOn }, quantity }) =>
    ({ batchId: id, name, quantity, unit, packageQuantity, packageUnit, expiresOn, location: "szafka" }));
/** The pantry after a plan, as the database would hold it. */
function after(batches: PantryBatch[], { updates, deletes }: ReturnType<typeof planPantryUse>) {
  const changed = new Map(updates.map(({ id, quantity }) => [id, quantity]));
  return batches.filter(({ id }) => !deletes.includes(id)).map((item) => {
    const quantity = changed.get(item.id) ?? item.quantity;
    return { ...item, quantity, expiresOn: quantity === 0 ? null : item.expiresOn };
  });
}

describe("what a dish takes", () => {
  it("counts grams out of packages and says what stays", () => {
    const rice = batch("ryż", 2, "opak", half);
    const { rows: [row], taken } = plan([need("ryżu", 300, "g")], [rice]);
    expect(row).toMatchObject({ kind: "measured", include: true, taken: 300, missing: 0, approximate: false, uses: [{ quantity: 0.6, before: 2, left: 1.4 }] });
    expect(taken).toEqual([{ batch: rice, quantity: 0.6, left: 1.4 }]);
  });

  it("scales with the servings and uses the nearest date first, across units", () => {
    const [later, sooner, undated] = [batch("ryż", 1, "kg", { expiresOn: "2027-03-01" }), batch("ryż", 200, "g", { expiresOn: "2027-01-05" }), batch("ryż", 1, "opak", half)];
    const { taken } = plan([need("ryż", 300, "g")], [later, sooner, undated], { servings: 4 });
    expect(taken.map(({ batch: { id }, quantity, left }) => [id, quantity, left])).toEqual([[sooner.id, 200, 0], [later.id, 0.4, 0.6]]);
  });

  it("takes what there is and says what was missing", () => {
    const { rows: [row], taken } = plan([need("mąka", 500, "g")], [batch("mąka", 0.2, "kg")]);
    expect(row).toMatchObject({ include: true, taken: 200, missing: 300 });
    expect(taken).toMatchObject([{ quantity: 0.2, left: 0 }]);
  });

  it("leaves out what is usually at home and what has no amount, until somebody says how much", () => {
    const [oil, salt] = [batch("oliwa", 1, "l"), batch("sól", 1, "kg")];
    const ingredients = [need("oliwa", 2, "lyzka", { usuallyAtHome: true }), need("sól", null, null)];
    expect(plan(ingredients, [oil, salt])).toMatchObject({ rows: [{ kind: "measured", include: false, uses: [] }, { kind: "manual", include: false, amount: null, unit: "kg" }], taken: [] });
    const chosen = plan(ingredients, [oil, salt], { choices: { oliwa: { include: true }, sól: { include: true, amount: { quantity: 0.01, unit: "kg" } } } });
    expect(chosen.taken.map(({ quantity }) => quantity)).toEqual([0.03, 0.01]);
    expect(plan(ingredients, [oil, salt], { choices: { sól: { include: true } } }).rows[1]).toMatchObject({ unclear: true, uses: [] });
  });

  it("marks amounts that go through a density", () => {
    expect(plan([need("mąka", 1, "szklanka")], [batch("mąka", 1, "kg")]).rows[0]).toMatchObject({ approximate: true, include: true });
  });

  it("asks for a package size once per batch, and counts with the answer", () => {
    const pasta = batch("makaron", 2, "opak");
    const ingredients = [need("makaron", 250, "g"), { ...need("makaronu", 100, "g"), id: "drugi" }];
    const { rows } = plan(ingredients, [pasta]);
    expect(rows).toMatchObject([{ kind: "manual", include: false, unit: "opak", askSizes: [{ id: pasta.id }] }, { askSizes: [] }]);
    const answered = plan(ingredients, [pasta], { sizes: { [pasta.id]: { quantity: 500, unit: "g" } } });
    expect(answered.rows[0]).toMatchObject({ kind: "measured", include: true, askSizes: [{ id: pasta.id }], uses: [{ quantity: 0.5, left: 1.5 }] });
    expect(answered.taken).toMatchObject([{ batch: { packageQuantity: 500, packageUnit: "g" }, quantity: 0.7, left: 1.3 }]);
    const byHand = plan(ingredients, [pasta], { choices: { makaron: { include: true, amount: { quantity: 1, unit: "opak" } } } });
    expect(byHand.taken).toMatchObject([{ quantity: 1, left: 1 }]);
    // Both at once: the amount keeps the unit it was typed in, so one package is not one gram.
    const both = plan([ingredients[0]], [pasta], { choices: { makaron: { include: true, amount: { quantity: 1, unit: "opak" } } }, sizes: { [pasta.id]: { quantity: 500, unit: "g" } } });
    expect(both.taken).toMatchObject([{ quantity: 1, left: 1 }]);
  });

  it("never overwrites a known size, and asks about the next unknown one only while it is needed", () => {
    const [known, first, second] = [batch("makaron", 1, "opak", half), batch("makaron", 1, "opak"), batch("makaron", 1, "opak")];
    const size = { quantity: 100, unit: "g" as const };
    expect(plan([need("makaron", 400, "g")], [known, first]).rows[0].askSizes).toEqual([]);
    expect(plan([need("makaron", 400, "g")], [known], { sizes: { [known.id]: size } }).taken).toMatchObject([{ quantity: 0.8 }]);
    expect(plan([need("makaron", 900, "g")], [first, second], { sizes: { [first.id]: size } }).rows[0].askSizes.map(({ id }) => id)).toEqual([first.id, second.id]);
  });

  it("shares one batch between two ingredients of the same product", () => {
    const butter = batch("masło", 250, "g");
    const ingredients = [need("masło", 200, "g"), { ...need("masła", 100, "g"), id: "drugie" }];
    const { rows, taken } = plan(ingredients, [butter]);
    expect(rows).toMatchObject([{ missing: 0, uses: [{ before: 250, left: 50 }] }, { taken: 50, missing: 50, uses: [{ quantity: 50, before: 50, left: 0 }] }]);
    expect(taken).toMatchObject([{ quantity: 250, left: 0 }]);
    // A row that is left out takes nothing from the other.
    expect(plan(ingredients, [butter], { choices: { masło: { include: false } } }).rows[1]).toMatchObject({ taken: 100, missing: 0 });
  });

  it("does not take from what nobody can count when an earlier row used the rest", () => {
    const { rows } = plan([need("ryż", 200, "g"), { ...need("ryżu", 100, "g"), id: "drugi" }], [batch("ryż", 200, "g"), batch("ryż", 1, "opak")]);
    expect(rows[1]).toMatchObject({ include: true, uses: [], taken: 0, missing: 100, unclear: false });
  });

  it("only says so when there is nothing at home", () => {
    expect(plan([need("por", 1, "szt")], [batch("por", 0, "szt")]).rows[0]).toMatchObject({ kind: "info", include: false, stock: [] });
    expect(plan([need("por", 1, "szt")], [], { choices: { por: { include: true } } }).rows[0].include).toBe(false);
  });

  it("three thirds of a package leave no crumbs, and thousandths stay exact", () => {
    const thirds = ["a", "b", "c"].map((id) => ({ ...need("ryż", 100, "g"), id }));
    const pack = batch("ryż", 1, "opak", { packageQuantity: 300, packageUnit: "g" });
    expect(plan(thirds, [pack]).taken).toMatchObject([{ quantity: 1, left: 0 }]);
    expect(plan([need("drożdże", 7, "g")], [batch("drożdże", 0.1, "kg")]).taken).toMatchObject([{ quantity: 0.007, left: 0.093 }]);
  });
});

describe("what the pantry keeps", () => {
  it("removes emptied batches, and leaves one row of a product that ran out", () => {
    const [a, b, old] = [batch("ryż", 100, "g", { expiresOn: "2027-01-01" }), batch("ryż", 100, "g"), batch("mleko", 1, "l")];
    expect(planPantryUse([a, b, old], plan([need("ryż", 150, "g")], [a, b, old]).taken)).toEqual({ updates: [{ id: b.id, quantity: 50 }], deletes: [a.id] });
    expect(planPantryUse([a, b, old], plan([need("ryż", 300, "g")], [a, b, old]).taken)).toEqual({ updates: [{ id: b.id, quantity: 0 }], deletes: [a.id] });
  });
});

describe("undoing", () => {
  const cookRice = (batches: PantryBatch[], quantity: number) => {
    const { taken } = plan([need("ryż", quantity, "g")], batches);
    return { taken: remember(taken), left: after(batches, planPantryUse(batches, taken)) };
  };

  it("adds to the batch as it is now, not the old value", () => {
    const rice = batch("ryż", 500, "g");
    const { taken, left } = cookRice([rice], 300);
    expect(planUndo([{ ...left[0], quantity: 50 }], taken)).toEqual({ inserts: [], updates: [{ id: rice.id, quantity: 350 }] });
  });

  it("brings back batches that were emptied and deleted, with their dates", () => {
    const [a, b] = [batch("ryż", 100, "g", { expiresOn: "2027-01-01", location: "lodowka" }), batch("ryż", 1, "opak", { ...half, expiresOn: "2027-02-01" })];
    const { taken, left } = cookRice([a, b], 600);
    const undone = planUndo(left, taken);
    // Two products in the pantry (grams and packages), each with its row kept at zero.
    expect(undone.inserts).toEqual([]);
    expect(undone.updates).toMatchObject([{ id: a.id, quantity: 100, expiresOn: "2027-01-01" }, { id: b.id, quantity: 1, expiresOn: "2027-02-01" }]);
    expect(planUndo([], taken).inserts).toMatchObject([{ name: "ryż", quantity: 100, expiresOn: "2027-01-01" }, { name: "ryż", quantity: 1, unit: "opak", ...half }]);
  });

  it("does not mix with a new purchase that took over the emptied row", () => {
    const rice = batch("ryż", 1, "opak", { ...half, expiresOn: "2027-01-01" });
    const { taken, left } = cookRice([rice], 500);
    const bought = [{ ...left[0], quantity: 3, packageQuantity: 1, packageUnit: "kg" as const, expiresOn: "2027-06-01" }];
    expect(planUndo(bought, taken)).toMatchObject({ updates: [], inserts: [{ quantity: 1, ...half, expiresOn: "2027-01-01" }] });
  });

  it("adds up when two amounts return to one batch", () => {
    const rice = batch("ryż", 100, "g");
    const taken = remember([{ batch: rice, quantity: 50, left: 0 }]);
    expect(planUndo([rice], [...taken, { ...taken[0], batchId: "usunięta", quantity: 25 }]).updates).toEqual([{ id: rice.id, quantity: 175 }]);
  });
});
