import { describe, expect, it } from "vitest";
import { parseIngredientList } from "../../src/modules/kitchen/ingredients";
import { matchKey } from "../../src/modules/kitchen/match-key";
import {
  matchRecipesToPantry, pantryStock, type MatchIngredient, type MatchPantryBatch, type MatchRecipe,
} from "../../src/modules/kitchen/pantry-match";

const today = "2026-12-09";
let nextId = 0;

function ingredient(name: string, extra: Partial<MatchIngredient> = {}): MatchIngredient {
  nextId += 1;
  return { id: `i${nextId}`, name, shoppingName: null, quantity: null, unit: null, usuallyAtHome: false, ...extra };
}

function recipe(title: string, ingredients: MatchIngredient[]): MatchRecipe {
  return { id: `r-${title}`, title, ingredients };
}

const batch = (name: string, quantity = 1, expiresOn: string | null = null): MatchPantryBatch =>
  ({ name, quantity, unit: null, packageQuantity: null, packageUnit: null, expiresOn });

describe("pantry stock", () => {
  it("adds batches up by name, whatever their case, diacritics or unit", () => {
    const stock = pantryStock([batch("Mąka", 0.5), batch("maka", 200), batch("Łosoś", 1)], today);
    expect([...stock.keys()]).toEqual(["maka", "losos"]);
    expect(stock.get("maka")?.name).toBe("Mąka");
  });

  it("leaves out products whose batches add up to zero", () => {
    expect(pantryStock([batch("mleko", 0, "2026-12-10"), batch("jajka", 0)], today).size).toBe(0);
  });

  it("takes the nearest date only from batches still in stock", () => {
    const stock = pantryStock([batch("mleko", 0, "2026-12-08"), batch("mleko", 1, "2026-12-12"), batch("mleko", 1, null)], today);
    expect(stock.get(matchKey("mleko"))).toMatchObject({ nearestExpiry: "2026-12-12", status: "soon" });
  });
});

describe("matching a recipe", () => {
  it("compares the shopping name when there is one, ignoring case and Polish characters", () => {
    const [match] = matchRecipesToPantry([recipe("Zupa", [
      ingredient("dyni", { shoppingName: "Dynia" }),
      ingredient("ŚMIETANA"),
      ingredient("koperek"),
    ])], [batch("dynia"), batch("smietana")], today);
    expect(match).toMatchObject({ needed: 3, available: 2 });
    expect(match.missing.map(({ name }) => name)).toEqual(["koperek"]);
  });

  it("does not match the recipe's own name when a different shopping name is set", () => {
    const matches = matchRecipesToPantry([recipe("Zupa", [ingredient("dyni", { shoppingName: "dynia piżmowa" })])], [batch("dynia")], today);
    expect(matches).toEqual([]);
  });

  it("does not count usually-at-home ingredients as needed or missing", () => {
    const [match] = matchRecipesToPantry([recipe("Jajecznica", [
      ingredient("jajka"), ingredient("sól", { usuallyAtHome: true }), ingredient("masło", { usuallyAtHome: true }),
    ])], [batch("jajka", 10)], today);
    expect(match).toMatchObject({ needed: 1, available: 1, missing: [] });
  });

  it("shows a near-dated usually-at-home product under „Zużyje” without counting it", () => {
    const [match] = matchRecipesToPantry([recipe("Tost", [
      ingredient("chleb"), ingredient("ser"), ingredient("masło", { usuallyAtHome: true }),
    ])], [batch("chleb"), batch("masło", 1, "2026-12-10")], today);
    expect(match).toMatchObject({ needed: 2, available: 1 });
    expect(match.missing.map(({ name }) => name)).toEqual(["ser"]);
    expect(match.expiring).toEqual([{ key: matchKey("masło"), name: "masło", expiresOn: "2026-12-10", status: "soon", counted: false }]);
  });

  it("leaves out a recipe whose only product at home is a near-dated usually-at-home one", () => {
    const recipes = [
      recipe("Tost", [ingredient("chleb"), ingredient("masło", { usuallyAtHome: true })]),
      recipe("Grzanki", [ingredient("masło", { usuallyAtHome: true })]),
    ];
    const pantry = [batch("masło", 1, "2026-12-09")];
    expect(matchRecipesToPantry(recipes, pantry, today)).toEqual([]);
    expect(matchRecipesToPantry(recipes, pantry, today, { product: "masło" })).toEqual([]);
  });

  it("treats a product with only empty batches as missing", () => {
    const [match] = matchRecipesToPantry([recipe("Naleśniki", [ingredient("mleko"), ingredient("jajka")])],
      [batch("mleko", 0, "2026-12-10"), batch("jajka", 4)], today);
    expect(match).toMatchObject({ needed: 2, available: 1, expiring: [] });
    expect(match.missing.map(({ name }) => name)).toEqual(["mleko"]);
  });

  it("counts a product listed twice once", () => {
    const [match] = matchRecipesToPantry([recipe("Gulasz", [ingredient("cebula"), ingredient("mięso"), ingredient("Cebula")])], [batch("mięso")], today);
    expect(match).toMatchObject({ needed: 2, available: 1 });
    expect(match.missing).toEqual([{ key: matchKey("cebula"), name: "cebula" }]);
  });

  it("lists used products past their date or due within a week, nearest first, with the pantry's statuses", () => {
    const [match] = matchRecipesToPantry([recipe("Placki", [
      ingredient("jogurt"), ingredient("mleko"), ingredient("jajka"), ingredient("mąka"),
    ])], [
      batch("jogurt", 1, "2026-12-15"), batch("mleko", 1, "2026-12-10"), batch("jajka", 6, "2026-12-07"), batch("mąka", 1, "2027-03-01"),
    ], today);
    expect(match.expiring.map(({ name, status }) => [name, status])).toEqual([
      ["jajka", "expired"], ["mleko", "soon"], ["jogurt", "week"],
    ]);
  });

  it("leaves out recipes with nothing in stock", () => {
    expect(matchRecipesToPantry([recipe("Sushi", [ingredient("ryż"), ingredient("łosoś")])], [batch("mleko")], today)).toEqual([]);
  });

  it("filters by product, by any spelling of its name", () => {
    const recipes = [recipe("Kakao", [ingredient("Mleko")]), recipe("Omlet", [ingredient("jajka"), ingredient("mleko")]), recipe("Tost", [ingredient("chleb")])];
    const matches = matchRecipesToPantry(recipes, [batch("mleko"), batch("chleb")], today, { product: "MLEKO" });
    expect(matches.map(({ recipe: { title } }) => title)).toEqual(["Kakao", "Omlet"]);
  });
});

describe("amounts", () => {
  const stock = (name: string, quantity: number, unit: MatchPantryBatch["unit"], size: Partial<MatchPantryBatch> = {}): MatchPantryBatch =>
    ({ ...batch(name, quantity), unit, ...size });
  const match = (ingredients: MatchIngredient[], ...pantry: MatchPantryBatch[]) => matchRecipesToPantry([recipe("Placki", ingredients)], pantry, today)[0];
  const names = (products: readonly { name: string }[]) => products.map(({ name }) => name);

  it("tells enough from too little and from who knows", () => {
    const placki = match([
      ingredient("mąki", { quantity: 500, unit: "g" }), ingredient("mleka", { quantity: 500, unit: "ml" }),
      ingredient("ryż", { quantity: 300, unit: "g" }), ingredient("jajka", { quantity: 2 }),
    ], stock("mąka", 10, "g"), stock("mleko", 2, "l"), stock("ryż", 2, "opak"));
    expect(placki).toMatchObject({ needed: 4, available: 1 });
    expect([names(placki.short), names(placki.unknown), names(placki.missing)]).toEqual([["mąki"], ["ryż"], ["jajka"]]);
    expect(placki.short[0]).toMatchObject({ need: { quantity: 500, unit: "g" }, comparison: { kind: "exact", available: 10, missing: 490 } });
  });

  it("adds up a product listed twice, but not cloves to heads", () => {
    const twice = [ingredient("masło", { quantity: 0.1, unit: "kg" }), ingredient("masła", { quantity: 50, unit: "g" })];
    expect(match(twice, stock("masło", 120, "g")).short[0]).toMatchObject({ need: { quantity: 150, unit: "g" }, comparison: { missing: 30 } });
    expect(match(twice, stock("masło", 1, "opak", { packageQuantity: 200, packageUnit: "g" }))).toMatchObject({ available: 1, short: [] });
    const garlic = [ingredient("czosnek", { quantity: 1 }), ingredient("ząbki czosnku", { quantity: 2 })];
    expect(names(match(garlic, stock("czosnek", 5, null)).unknown)).toEqual(["czosnek"]);
  });

  it("shows a recipe there is only a little for, after the ones there is enough for", () => {
    const recipes = [recipe("A mało", [ingredient("ryż", { quantity: 1, unit: "kg" })]), recipe("B dość", [ingredient("ryż", { quantity: 100, unit: "g" })])];
    expect(names(matchRecipesToPantry(recipes, [stock("ryż", 200, "g")], today).map(({ recipe: { title } }) => ({ name: title })))).toEqual(["B dość", "A mało"]);
  });
});

describe("Polish inflection", () => {
  /** A recipe written the way people write it, parsed like the recipe form does. */
  const pasted = (title: string, text: string) =>
    recipe(title, parseIngredientList(text).map(({ name }) => ingredient(name)));

  it("matches natural recipe lines against products in the nominative", () => {
    const [match] = matchRecipesToPantry([pasted("Naleśniki", [
      "200 g mąki", "3 jajka", "2 łyżki masła", "szklanka mleka", "pół kilo ziemniaków", "2 ząbki czosnku",
      "200 g sera żółtego", "100 g cukru", "1 kg pomidorów", "3 jajek",
    ].join("\n"))], [
      batch("mąka"), batch("jajka"), batch("masło"), batch("mleko"), batch("ziemniaki"), batch("czosnek"),
      batch("ser żółty"), batch("cukier"), batch("pomidory"),
    ], today);
    expect(match).toMatchObject({ needed: 9, available: 9, missing: [] });
  });

  it.each([
    ["mąki", "mąka"], ["mąką", "Mąka"], ["jajek", "jajko"], ["jaj", "jajka"], ["masła", "masło"], ["masłem", "masło"],
    ["mleka", "mleko"], ["mlekiem", "mleko"], ["śmietany", "śmietana"], ["sera", "ser"], ["jogurtu", "jogurt"],
    ["ryżu", "ryż"], ["makaronu", "makaron"], ["oliwy", "oliwa"], ["oleju", "olej"], ["soli", "sól"], ["pieprzu", "pieprz"],
    ["cebuli", "cebula"], ["czosnku", "czosnek"], ["ziemniaków", "ziemniaki"], ["pomidorów", "pomidor"], ["cukru", "cukier"],
    ["kurczaka", "kurczak"], ["koperku", "koperek"], ["jogurtu naturalnego", "jogurt naturalny"], ["sera żółtego", "ser żółty"],
  ])("„%s” in a recipe finds „%s” in the pantry", (recipeName, pantryName) => {
    expect(matchKey(recipeName)).toBe(matchKey(pantryName));
  });

  it.each([
    ["ser", "serek"], ["sera", "serka"], ["mąka", "makaron"], ["mąki", "makaronu"], ["mąka", "mak"], ["masło", "masa"],
    ["mleko", "mleko kokosowe"], ["ryż", "ryżowy makaron"], ["sól", "solona ryba"],
  ])("„%s” and „%s” stay different products", (a, b) => {
    expect(matchKey(a)).not.toBe(matchKey(b));
  });

  it("keeps the name as written for the card and the shopping list", () => {
    const [match] = matchRecipesToPantry([pasted("Placki", "200 g mąki\n500 ml mleka")], [batch("mleko", 1, "2026-12-10")], today);
    expect(match.missing.map(({ name }) => name)).toEqual(["mąki"]);
    expect(match.expiring.map(({ name }) => name)).toEqual(["mleko"]);
  });

  it("finds recipes by the pantry product's name, whatever the recipe's form", () => {
    const recipes = [pasted("Kakao", "szklanka mleka"), pasted("Omlet", "3 jajka\n50 ml mleka"), pasted("Tost", "chleb")];
    const matches = matchRecipesToPantry(recipes, [batch("mleko"), batch("chleb")], today, { product: "Mleko" });
    expect(matches.map(({ recipe: { title } }) => title)).toEqual(["Kakao", "Omlet"]);
  });
});

describe("ranking", () => {
  const titles = (recipes: MatchRecipe[], pantry: MatchPantryBatch[]) =>
    matchRecipesToPantry(recipes, pantry, today).map(({ recipe: { title } }) => title);

  it("puts recipes using the nearest (or past) date first, before better coverage", () => {
    expect(titles([
      recipe("Pełne", [ingredient("ryż"), ingredient("fasola")]),
      recipe("Jutro", [ingredient("mleko"), ingredient("kakao")]),
      recipe("Po terminie", [ingredient("jogurt"), ingredient("granola"), ingredient("miód")]),
    ], [batch("ryż"), batch("fasola"), batch("mleko", 1, "2026-12-10"), batch("jogurt", 1, "2026-12-08")]))
      .toEqual(["Po terminie", "Jutro", "Pełne"]);
  });

  it("then the larger share of products in stock", () => {
    expect(titles([
      recipe("Połowa", [ingredient("ryż"), ingredient("fasola")]),
      recipe("Dwie trzecie", [ingredient("ryż"), ingredient("cebula"), ingredient("pomidory")]),
    ], [batch("ryż"), batch("cebula")])).toEqual(["Dwie trzecie", "Połowa"]);
  });

  it("does not lift a recipe for a near-dated usually-at-home product", () => {
    expect(titles([
      recipe("Słaby", [ingredient("ryż"), ...["a1", "a2", "a3", "a4", "a5"].map((name) => ingredient(`brak ${name}`)),
        ingredient("masło", { usuallyAtHome: true })]),
      recipe("Pełny", [ingredient("ryż"), ingredient("kurczak")]),
    ], [batch("ryż"), batch("kurczak"), batch("masło", 1, "2026-12-10")])).toEqual(["Pełny", "Słaby"]);
  });

  it("then fewer missing products, then the title", () => {
    expect(titles([
      recipe("Zapiekanka", [ingredient("ser"), ingredient("makaron"), ingredient("szynka"), ingredient("śmietana")]),
      recipe("Bułka", [ingredient("ser"), ingredient("bułka")]),
      recipe("Agrest", [ingredient("ser"), ingredient("agrest")]),
    ], [batch("ser"), batch("makaron")])).toEqual(["Agrest", "Bułka", "Zapiekanka"]);
  });

  it("sorts Polish titles alphabetically on a tie", () => {
    expect(titles([
      recipe("Żurek", [ingredient("kiełbasa")]), recipe("Łazanki", [ingredient("kiełbasa")]), recipe("Leczo", [ingredient("kiełbasa")]),
    ], [batch("kiełbasa")])).toEqual(["Leczo", "Łazanki", "Żurek"]);
  });
});
