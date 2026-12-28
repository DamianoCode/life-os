import { describe, expect, it } from "vitest";
import { itemKey } from "../../src/modules/kitchen/merge";
import { planWeekShopping, type PlannedEntry, type PlannedIngredient } from "../../src/modules/meal-plan/shopping-plan";

const ing = (name: string, quantity: number | null, unit: PlannedIngredient["unit"], extra: Partial<PlannedIngredient> = {}): PlannedIngredient => ({
  name, shoppingName: null, quantity, unit, usuallyAtHome: false, ...extra,
});
const entry = (entryId: string, ingredients: PlannedIngredient[], extra: Partial<PlannedEntry> = {}): PlannedEntry => ({
  entryId, servings: 4, recipeServings: 4, addedToListAt: null, ingredients, ...extra,
});
const brief = (items: ReturnType<typeof planWeekShopping>) => items.map(({ name, unit, needed }) => [name, unit, needed]);

describe("planWeekShopping: the pantry's own words", () => {
  it("finds the product in another form of its name", () => {
    const items = planWeekShopping([entry("a", [ing("szpinaku", 200, "g"), ing("makaronu", 250, "g"), ing("mąki", 1, "kg")])], {
      pantry: [{ name: "szpinak", unit: "g", quantity: 200 }, { name: "Makaron", unit: "g", quantity: 100 }, { name: "mąka", unit: "g", quantity: 500 }],
    });
    expect(items.map(({ name, inPantry, toBuy, selected }) => [name, inPantry, toBuy, selected]))
      .toEqual([["szpinak", 200, 0, false], ["makaron", 100, 150, true], ["mąka", 0.5, 0.5, true]]);
  });

  it("counts one stock once for two forms of the same product", () => {
    const items = planWeekShopping([entry("a", [ing("dynia", 300, "g", { shoppingName: "dynia" })]), entry("b", [ing("dyni", 400, "g", { shoppingName: "dynie" })])], {
      pantry: [{ name: "dynia", unit: "g", quantity: 500 }],
    });
    expect(items.map(({ toBuy }) => toBuy)).toEqual([0, 200]);
  });
});

describe("planWeekShopping: amounts", () => {
  it("scales each entry from recipe servings to planned servings", () => {
    const items = planWeekShopping([
      entry("a", [ing("mąka", 200, "g"), ing("jajka", 3, "szt"), ing("mleko", 0.5, "l"), ing("sól", null, null)], { servings: 6 }),
    ]);
    expect(brief(items)).toEqual([["mąka", "g", 300], ["jajka", "szt", 4.5], ["mleko", "l", 0.75], ["sól", null, null]]);
  });

  it("merges the same product from two recipes and uses the shopping name", () => {
    const items = planWeekShopping([
      entry("zupa", [ing("dyni", 500, "g", { shoppingName: "dynia" })]),
      entry("ciasto", [ing("dynia", 300, "g")], { servings: 2, recipeServings: 4 }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: itemKey("dynia", "g"), name: "dynia", needed: 650, entryIds: ["zupa", "ciasto"] });
  });

  it("ignores case, spaces and diacritics and keeps the first name as written", () => {
    const items = planWeekShopping([
      entry("a", [ing("Mąka pszenna", 100, "g")]),
      entry("b", [ing("  maka   PSZENNA ", 150, "g")]),
      entry("c", [ing("Masło", 1, "opak"), ing("maslo", 1, "opak")]),
    ]);
    expect(brief(items)).toEqual([["Mąka pszenna", "g", 250], ["Masło", "opak", 2]]);
  });

  it("treats null quantities like the shopping list: a known amount wins, all-null stays null", () => {
    const items = planWeekShopping([
      entry("a", [ing("jajka", null, "szt"), ing("pieprz", null, null)]),
      entry("b", [ing("jajka", 2, "szt"), ing("pieprz", null, null)]),
    ]);
    expect(brief(items)).toEqual([["jajka", "szt", 2], ["pieprz", null, null]]);
  });

  it("adds g to kg and keeps any other units apart", () => {
    const items = planWeekShopping([entry("a", [ing("mąka", 1, "kg"), ing("mąka", 200, "g"), ing("mąka", null, null)])]);
    expect(brief(items)).toEqual([["mąka", "kg", 1.2], ["mąka", null, null]]);
  });

  it("removes float noise when summing", () => {
    const items = planWeekShopping([entry("a", [ing("oliwa", 0.1, "l")]), entry("b", [ing("oliwa", 0.2, "l")])]);
    expect(items[0].needed).toBe(0.3);
  });

  it("throws for a non-positive serving count", () => {
    expect(() => planWeekShopping([entry("a", [ing("mąka", 1, "kg")], { servings: 0 })])).toThrow(RangeError);
  });
});

describe("planWeekShopping: grams and kilograms, millilitres and litres", () => {
  const row = (ingredients: PlannedIngredient[], options: Parameters<typeof planWeekShopping>[1] = {}) =>
    planWeekShopping([entry("a", ingredients)], options).map(({ name, unit, needed, inPantry, toBuy, selected }) => [name, unit, needed, inPantry, toBuy, selected]);

  it("finds 100 g of rice in a kilogram and half a litre of milk in a litre", () => {
    expect(row([ing("ryżu", 100, "g"), ing("mleka", 500, "ml")], {
      pantry: [{ name: "ryż", unit: "kg", quantity: 1 }, { name: "mleko", unit: "l", quantity: 1 }],
    })).toEqual([["ryż", "g", 100, 1000, 0, false], ["mleko", "ml", 500, 1000, 0, false]]);
  });

  it("adds batches and recipes in both units up, and says a large amount in the larger one", () => {
    expect(row([ing("ryż", 1, "kg"), ing("ryż", 700, "g")], { pantry: [{ name: "ryż", unit: "g", quantity: 150 }, { name: "ryż", unit: "kg", quantity: 0.05 }] }))
      .toEqual([["ryż", "kg", 1.7, 0.2, 1.5, true]]);
    expect(row([ing("mąka", 1500, "g")])).toEqual([["mąka", "kg", 1.5, null, 1.5, true]]);
    expect(row([ing("mąka", 0.4, "kg")])).toEqual([["mąka", "kg", 0.4, null, 0.4, true]]);
    expect(row([ing("mąka", 1, "kg")], { pantry: [{ name: "mąka", unit: "g", quantity: 950 }] })).toEqual([["mąka", "g", 1000, 950, 50, true]]);
  });

  it("scales 0.125 kg to the gram, not to 130 g", () => {
    expect(row([ing("masło", 0.125, "kg")])).toEqual([["masło", "kg", 0.125, null, 0.125, true]]);
    expect(planWeekShopping([entry("a", [ing("masło", 0.125, "kg")], { servings: 6 })])[0]).toMatchObject({ needed: 0.188, unit: "kg" });
  });

  it("never rounds: an amount kilograms cannot say to the gram stays in grams", () => {
    expect(row([ing("drożdże", 2, "kg")], { pantry: [{ name: "drożdże", unit: "g", quantity: 0.5 }] })).toEqual([["drożdże", "g", 2000, 0.5, 1999.5, true]]);
    expect(row([ing("szafran", 1, "kg")], { pantry: [{ name: "szafran", unit: "g", quantity: 0.125 }] })).toEqual([["szafran", "g", 1000, 0.125, 999.875, true]]);
  });

  it("uses one stock once across both units", () => {
    // Two names somebody chose on purpose: two rows, one bag in the pantry.
    expect(row([ing("dyni", 600, "g", { shoppingName: "dynia" }), ing("dyni", 0.6, "kg", { shoppingName: "dynie" })], {
      pantry: [{ name: "dynia", unit: "kg", quantity: 1 }],
    })).toEqual([["dynia", "g", 600, 1000, 0, false], ["dynie", "kg", 0.6, 0.4, 0.2, true]]);
  });

  it("does not guess spoons, glasses, pieces, packages, nor weight from volume", () => {
    const pantry = (["kg", "l", null] as const).map((unit) => ({ name: "mąka", unit, quantity: 5 }));
    expect(row([ing("mąka", 2, "lyzka"), ing("mąka", 1, "szklanka"), ing("mąka", 1, "szt"), ing("mąka", 1, "opak")], { pantry }).map(([, unit, , inPantry]) => [unit, inPantry]))
      .toEqual([["lyzka", null], ["szklanka", null], ["szt", null], ["opak", null]]);
    expect(row([ing("mąka", 200, "g")], { pantry: [{ name: "mąka", unit: "l", quantity: 5 }] })[0][3]).toBeNull();
  });

  it("speaks the unit of the item already on the list, so they join", () => {
    expect(row([ing("ryżu", 100, "g")], { list: [{ name: "Ryż", unit: "kg" }] })).toEqual([["ryż", "kg", 0.1, null, 0.1, true]]);
    expect(row([ing("ryżu", 2000, "g")], { list: [{ name: "ryż", unit: "g" }] })).toEqual([["ryż", "g", 2000, null, 2000, true]]);
    // Not at the price of a rounded amount.
    expect(row([ing("ryżu", 100, "g")], { list: [{ name: "ryż", unit: "kg" }], pantry: [{ name: "ryż", unit: "g", quantity: 0.5 }] })[0].slice(1, 5)).toEqual(["g", 100, 0.5, 99.5]);
  });
});

describe("planWeekShopping: the name to buy by", () => {
  const names = (ingredients: PlannedIngredient[], options: Parameters<typeof planWeekShopping>[1] = {}) => planWeekShopping([entry("a", ingredients)], options).map(({ name }) => name);

  it("is in the nominative for words it knows", () => {
    expect(names([ing("pomidorów", 4, null), ing("ryżu", 100, "g"), ing("mąki", 200, "g"), ing("makaronu", 250, "g")])).toEqual(["pomidory", "ryż", "mąka", "makaron"]);
  });

  it("comes ready from the list, then the week's recipes, then the pantry, also without subtracting it", () => {
    expect(names([ing("sera żółtego", 100, "g")], { names: ["ser żółty"] })).toEqual(["ser żółty"]);
    expect(names([ing("szpinaku", 100, "g")], { list: [{ name: "szpinaki", unit: null }], names: ["szpinak"] })).toEqual(["szpinaki"]);
    expect(names([ing("dyni", 100, "g", { shoppingName: "dynia" }), ing("dyni", 200, "g")])).toEqual(["dynia"]);
  });

  it("knows the short words endings alone do not reach", () => {
    expect(planWeekShopping([entry("a", [ing("fety", 100, "g")])], { pantry: [{ name: "feta", unit: "kg", quantity: 0.2 }] })[0]).toMatchObject({ name: "feta", toBuy: 0, selected: false });
  });

  it("never replaces the recipe's own shopping name", () => {
    expect(names([ing("ryżu", 100, "g", { shoppingName: "ryżu do sushi" })], { names: ["ryż"], list: [{ name: "ryż", unit: "g" }] })).toEqual(["ryżu do sushi"]);
  });

  it("leaves alone what it is not sure of", () => {
    const written = ["ząbki czosnku", "mąki pszennej", "rukoli", "maki", "Mleko"];
    expect(names(written.map((name) => ing(name, 1, null)), { names: ["czosnek", "mleko"] })).toEqual(written);
  });

  it("joins two forms of one product into one row", () => {
    const [only, ...others] = planWeekShopping([entry("a", [ing("ryżu", 100, "g")]), entry("b", [ing("ryż", 1, "kg")])]);
    expect(others).toEqual([]);
    expect(only).toMatchObject({ name: "ryż", unit: "kg", needed: 1.1, entryIds: ["a", "b"] });
  });
});

describe("planWeekShopping: already added entries", () => {
  const plan = [
    entry("done", [ing("ryż", 200, "g")], { addedToListAt: new Date("2026-12-07T10:00:00Z") }),
    entry("new", [ing("ryż", 100, "g"), ing("kurczak", 500, "g")]),
  ];

  it("skips entries already sent to the list by default", () => {
    expect(planWeekShopping(plan).map(({ name, needed, entryIds }) => [name, needed, entryIds])).toEqual([
      ["ryż", 100, ["new"]], ["kurczak", 500, ["new"]],
    ]);
  });

  it("includes them when asked", () => {
    expect(planWeekShopping(plan, { includeAlreadyAdded: true }).map(({ name, needed, entryIds }) => [name, needed, entryIds])).toEqual([
      ["ryż", 300, ["done", "new"]], ["kurczak", 500, ["new"]],
    ]);
  });

  it("returns nothing for an empty or fully added week", () => {
    expect(planWeekShopping([])).toEqual([]);
    expect(planWeekShopping([plan[0]])).toEqual([]);
  });
});

describe("planWeekShopping: pantry", () => {
  const plan = [entry("a", [ing("mleko", 2, "l"), ing("ser", 200, "g"), ing("jogurt", 1, "szt"), ing("chleb", 1, "szt")])];

  it("without a pantry inPantry is null and toBuy equals needed", () => {
    expect(planWeekShopping(plan).map(({ inPantry, toBuy, selected }) => [inPantry, toBuy, selected])).toEqual([
      [null, 2, true], [null, 200, true], [null, 1, true], [null, 1, true],
    ]);
  });

  it("subtracts summed pantry batches of the same product and unit", () => {
    const items = planWeekShopping(plan, {
      pantry: [
        { name: "Mleko", unit: "l", quantity: 0.5 },
        { name: "mleko", unit: "l", quantity: 0.25 },
        { name: "ser", unit: "g", quantity: 500 },
        { name: "jogurt", unit: "szt", quantity: 0 },
        { name: "chleb", unit: null, quantity: 3 },
      ],
    });
    expect(items.map(({ name, inPantry, toBuy, selected }) => [name, inPantry, toBuy, selected])).toEqual([
      ["mleko", 0.75, 1.25, true], // partial
      ["ser", 500, 0, false], // fully covered: nothing to buy, not ticked
      ["jogurt", 0, 1, true], // a pantry row with 0 counts as a match
      ["chleb", null, 1, true], // different unit: no match
    ]);
  });

  it("matches pantry names case- and diacritics-insensitively against the shopping name", () => {
    const items = planWeekShopping([entry("a", [ing("dyni", 1, "kg", { shoppingName: "dynia" })])], {
      pantry: [{ name: "DYNIA", unit: "kg", quantity: 0.4 }],
    });
    expect(items[0]).toMatchObject({ inPantry: 0.4, toBuy: 0.6, selected: true });
  });

  it("with an unknown amount ticks only when the pantry has none", () => {
    const items = planWeekShopping([entry("a", [ing("koperek", null, null), ing("natka", null, null), ing("szczypiorek", null, null)])], {
      pantry: [{ name: "koperek", unit: null, quantity: 1 }, { name: "natka", unit: null, quantity: 0 }],
    });
    expect(items.map(({ name, inPantry, toBuy, selected }) => [name, inPantry, toBuy, selected])).toEqual([
      ["koperek", 1, null, false], ["natka", 0, null, true], ["szczypiorek", null, null, true],
    ]);
  });
});

describe("planWeekShopping: usually at home", () => {
  it("is usually at home only when every contributing ingredient is, and then not ticked", () => {
    const items = planWeekShopping([
      entry("a", [ing("sól", null, null, { usuallyAtHome: true }), ing("oliwa", 2, "lyzka", { usuallyAtHome: true })]),
      entry("b", [ing("sól", null, null, { usuallyAtHome: true }), ing("oliwa", 1, "lyzka")]),
    ]);
    expect(items.map(({ name, usuallyAtHome, selected }) => [name, usuallyAtHome, selected])).toEqual([
      ["sól", true, false], ["oliwa", false, true],
    ]);
  });
});

describe("planWeekShopping: ordering", () => {
  it("orders rows by first appearance: entry order, then ingredient order", () => {
    const items = planWeekShopping([
      entry("a", [ing("cebula", 1, "szt"), ing("marchew", 2, "szt")]),
      entry("b", [ing("ziemniaki", 1, "kg"), ing("cebula", 2, "szt")]),
      entry("c", [ing("marchew", 1, "szt"), ing("czosnek", 1, "szt")]),
    ]);
    expect(items.map(({ name, entryIds }) => [name, entryIds])).toEqual([
      ["cebula", ["a", "b"]], ["marchew", ["a", "c"]], ["ziemniaki", ["b"]], ["czosnek", ["c"]],
    ]);
  });

  it("lists an entry once even if it contributes the same product twice", () => {
    const items = planWeekShopping([entry("a", [ing("cebula", 1, "szt"), ing("Cebula", 1, "szt")])]);
    expect(items[0]).toMatchObject({ needed: 2, entryIds: ["a"] });
  });
});
