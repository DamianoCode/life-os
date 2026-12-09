import { describe, expect, it } from "vitest";
import {
  matchRecipesToPantry, pantryStock, type MatchIngredient, type MatchPantryBatch, type MatchRecipe,
} from "../../src/modules/kitchen/pantry-match";

const today = "2026-12-09";
let nextId = 0;

function ingredient(name: string, extra: Partial<MatchIngredient> = {}): MatchIngredient {
  nextId += 1;
  return { id: `i${nextId}`, name, shoppingName: null, usuallyAtHome: false, ...extra };
}

function recipe(title: string, ingredients: MatchIngredient[]): MatchRecipe {
  return { id: `r-${title}`, title, ingredients };
}

const batch = (name: string, quantity = 1, expiresOn: string | null = null): MatchPantryBatch => ({ name, quantity, expiresOn });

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
    expect(stock.get("mleko")).toMatchObject({ nearestExpiry: "2026-12-12", status: "soon" });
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
    const matches = matchRecipesToPantry([recipe("Zupa", [ingredient("dyni", { shoppingName: "dynia" })])], [batch("dyni")], today);
    expect(matches).toEqual([]);
  });

  it("does not count usually-at-home ingredients as needed or missing", () => {
    const [match] = matchRecipesToPantry([recipe("Jajecznica", [
      ingredient("jajka"), ingredient("sól", { usuallyAtHome: true }), ingredient("masło", { usuallyAtHome: true }),
    ])], [batch("jajka", 10)], today);
    expect(match).toMatchObject({ needed: 1, available: 1, missing: [] });
  });

  it("still reports a near-dated product used by a usually-at-home ingredient", () => {
    const [match] = matchRecipesToPantry([recipe("Tost", [
      ingredient("chleb"), ingredient("masło", { usuallyAtHome: true }),
    ])], [batch("masło", 1, "2026-12-10")], today);
    expect(match).toMatchObject({ needed: 1, available: 0 });
    expect(match.missing.map(({ name }) => name)).toEqual(["chleb"]);
    expect(match.expiring).toEqual([{ key: "maslo", name: "masło", expiresOn: "2026-12-10", status: "soon" }]);
  });

  it("keeps a recipe of only usually-at-home products when it uses a near date, with nothing to count", () => {
    const [match] = matchRecipesToPantry([recipe("Grzanki", [ingredient("masło", { usuallyAtHome: true })])],
      [batch("masło", 1, "2026-12-09")], today);
    expect(match).toMatchObject({ needed: 0, available: 0, missing: [] });
    expect(match.expiring.map(({ status }) => status)).toEqual(["soon"]);
  });

  it("treats a product with only empty batches as missing", () => {
    const [match] = matchRecipesToPantry([recipe("Naleśniki", [ingredient("mleko"), ingredient("jajka")])],
      [batch("mleko", 0, "2026-12-10"), batch("jajka", 4)], today);
    expect(match).toMatchObject({ needed: 2, available: 1, expiring: [] });
    expect(match.missing.map(({ name }) => name)).toEqual(["mleko"]);
  });

  it("counts a product listed twice once, and keeps both rows for the shopping sheet", () => {
    const first = ingredient("cebula");
    const second = ingredient("Cebula");
    const [match] = matchRecipesToPantry([recipe("Gulasz", [first, ingredient("mięso"), second])], [batch("mięso")], today);
    expect(match).toMatchObject({ needed: 2, available: 1 });
    expect(match.missing).toEqual([{ key: "cebula", name: "cebula", ingredientIds: [first.id, second.id] }]);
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
