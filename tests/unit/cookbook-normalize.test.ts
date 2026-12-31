import { describe, expect, it } from "vitest";
import { AiError } from "../../src/modules/ai/errors";
import { cookbookMaxIngredients, cookbookMaxRecipesPerFragment } from "../../src/modules/kitchen/cookbook/limits";
import {
  cookbookRecipeInput, cookbookWarnings, normalizeCookbookFragment, truncateText,
} from "../../src/modules/kitchen/cookbook/normalize";
import { cookbookOutputSchema } from "../../src/modules/kitchen/cookbook/prompt";
import { recipeInputSchema } from "../../src/modules/kitchen/validation";
import { planWeekShopping } from "../../src/modules/meal-plan/shopping-plan";

const recipe = (patch: Record<string, unknown> = {}) => ({
  title: "Zupa z rzepy próbnej",
  page: 3,
  servings: 4,
  prepMinutes: 40,
  ingredients: [
    { line: "10 dag masła", baseName: "masło" },
    { line: "2 ząbki czosnku", baseName: "czosnek" },
    { line: "3 jajka", baseName: "jajka" },
    { line: "sól do smaku", baseName: "Sól" },
  ],
  steps: ["Rzepę obierz.", "  Gotuj\n30 minut. "],
  continuesAfterText: false,
  ...patch,
});
const read = (recipes: unknown[], pages = [3, 4]) => normalizeCookbookFragment({ recipes }, pages);
const one = (patch: Record<string, unknown> = {}) => read([recipe(patch)]).recipes[0];

describe("cookbook answer → recipes for the preview", () => {
  it("parses the book's lines with the recipe parser and keeps the base name for shopping", () => {
    expect(read([recipe()])).toEqual({
      recipes: [{
        title: "Zupa z rzepy próbnej",
        page: 3,
        servings: 4,
        prepMinutes: 40,
        instructions: "Rzepę obierz.\nGotuj 30 minut.",
        ingredients: [
          { name: "masła", quantity: 100, unit: "g", note: null, shoppingName: "masło", line: "10 dag masła" },
          // A measure outside the database's units keeps the name: no alias that would add cloves to heads.
          { name: "ząbki czosnku", quantity: 2, unit: null, note: null, shoppingName: null, line: "2 ząbki czosnku" },
          // The same name as the line's (only case or diacritics differ): no separate shopping name.
          { name: "jajka", quantity: 3, unit: null, note: null, shoppingName: null, line: "3 jajka" },
          { name: "sól", quantity: null, unit: null, note: "do smaku", shoppingName: null, line: "sól do smaku" },
        ],
        incomplete: false,
        warnings: [],
      }],
      warnings: [],
    });
  });

  it.each([
    [{ baseName: null }, null],
    [{ baseName: "   " }, null],
    [{ baseName: "\u0000" }, null],
    [{ baseName: "MASŁA" }, null],
    [{ baseName: "m".repeat(130) }, "m".repeat(120)],
  ])("uses the base name %j only when it is a different, valid name", (patch, shoppingName) => {
    const [ingredient] = one({ ingredients: [{ line: "10 dag masła", ...patch }] }).ingredients;
    expect(ingredient.shoppingName).toBe(shoppingName);
  });

  it("defaults the servings and keeps them, the time and the page within the database's limits", () => {
    expect(one({ servings: null })).toMatchObject({ servings: 4, warnings: [cookbookWarnings.noServings] });
    expect(one({ servings: 0 })).toMatchObject({ servings: 4, warnings: [cookbookWarnings.servingsOutOfRange] });
    expect(one({ servings: 2.5 })).toMatchObject({ servings: 4, warnings: [cookbookWarnings.servingsOutOfRange] });
    expect(one({ servings: 120 })).toMatchObject({ servings: 50, warnings: [cookbookWarnings.servingsOutOfRange] });
    expect(one({ prepMinutes: 0 })).toMatchObject({ prepMinutes: null, warnings: [cookbookWarnings.prepOutOfRange] });
    expect(one({ prepMinutes: 2000 })).toMatchObject({ prepMinutes: null });
    expect(one({ prepMinutes: null })).toMatchObject({ prepMinutes: null, warnings: [] });
    expect(one({ page: 4 })).toMatchObject({ page: 4, warnings: [] });
    expect(one({ page: 5 })).toMatchObject({ page: null, warnings: [cookbookWarnings.noPage] });
    expect(one({ page: null })).toMatchObject({ page: null, warnings: [cookbookWarnings.noPage] });
    expect(one({ page: "3" })).toMatchObject({ page: null });
  });

  it("cuts long text to the database's limits without splitting a surrogate pair", () => {
    const result = one({
      title: `${"T".repeat(119)}🍲 dalej`,
      ingredients: [{ line: `1 kg ${"m".repeat(200)} (${"u".repeat(300)})`, baseName: null }],
      steps: ["s".repeat(15_000), "t".repeat(15_000)],
    });
    expect(result.title).toBe("T".repeat(119));
    expect(result.ingredients[0].name).toHaveLength(120);
    expect(result.ingredients[0].note).toHaveLength(200);
    expect(result.instructions).toHaveLength(20_000);
    expect(result.incomplete).toBe(true);
    expect(result.warnings).toEqual([cookbookWarnings.titleCut, cookbookWarnings.linesCut, cookbookWarnings.instructionsCut]);
    expect(truncateText("ab🍲", 3)).toBe("ab");
  });

  it("removes characters Postgres or JSON would reject", () => {
    const result = one({
      title: "Zupa\u0000 z\uD800 rzepy",
      ingredients: [{ line: "2 jajka\u0000\uDC00", baseName: "jajko\u0007" }],
      steps: ["Gotuj\u0000."],
    });
    expect(result).toMatchObject({ title: "Zupa z rzepy", instructions: "Gotuj." });
    expect(result.ingredients[0]).toMatchObject({ name: "jajka", shoppingName: "jajko", line: "2 jajka" });
    expect(JSON.stringify(result)).not.toMatch(/\\u0000|\\ud[89ab]/i);
  });

  it("skips sub-headings, empty lines and lines without a name", () => {
    const result = one({ ingredients: [
      { line: "Ciasto:", baseName: null }, { line: "  ", baseName: null }, { line: "-", baseName: null },
      { line: "200 g mąki", baseName: "mąka" }, { line: "(opcjonalnie)", baseName: null },
    ] });
    expect(result.ingredients.map(({ line }) => line)).toEqual(["200 g mąki"]);
  });

  it("leaves out an amount the database would refuse", () => {
    const [tiny, huge] = one({ ingredients: [{ line: "0,0001 kg soli", baseName: null }, { line: "99999999 g mąki", baseName: null }] }).ingredients;
    expect(tiny).toMatchObject({ quantity: null, unit: null, name: "soli" });
    expect(huge).toMatchObject({ quantity: null, unit: null, name: "mąki" });
  });

  it("keeps at most the ingredient limit and says so", () => {
    const ingredients = Array.from({ length: cookbookMaxIngredients + 5 }, (_, index) => ({ line: `${index + 1} g soli`, baseName: null }));
    const result = one({ ingredients });
    expect(result.ingredients).toHaveLength(cookbookMaxIngredients);
    expect(result.warnings).toContain(cookbookWarnings.tooManyIngredients);
  });

  it("warns when a recipe continues past the fragment, or has no ingredients", () => {
    expect(one({ continuesAfterText: true })).toMatchObject({ incomplete: true, warnings: [cookbookWarnings.incomplete] });
    expect(one({ ingredients: [] }).warnings).toEqual([cookbookWarnings.noIngredients]);
  });

  it("leaves out recipes without a usable title or with a malformed shape, and says how many", () => {
    const result = read([recipe({ title: "  " }), recipe({ title: "\u0000\u200B " }), recipe({ ingredients: "masło" }), null, recipe({ title: "Placki" })]);
    expect(result.recipes.map(({ title }) => title)).toEqual(["Placki"]);
    expect(result.warnings).toEqual(["Pominięto nieczytelne przepisy: 4."]);
  });

  it("keeps at most the recipe limit of a fragment", () => {
    const result = read(Array.from({ length: cookbookMaxRecipesPerFragment + 3 }, (_, index) => recipe({ title: `Zupa ${index}` })));
    expect(result.recipes).toHaveLength(cookbookMaxRecipesPerFragment);
    expect(result.warnings).toHaveLength(1);
  });

  it.each([null, [], "tekst", { recipes: "nie lista" }, {}])("refuses a malformed answer %j as an invalid response", (raw) => {
    expect(() => normalizeCookbookFragment(raw, [1])).toThrow(AiError);
  });

  it("gives only recipes the save accepts, even from a hostile answer", () => {
    const hostile = [
      recipe({ title: "x".repeat(5000), servings: -1, prepMinutes: 1e9, page: 1e9, steps: ["\u0000".repeat(30_000)] }),
      recipe({ ingredients: Array.from({ length: 200 }, () => ({ line: `${"9".repeat(12)} kg ${"\uD83C".repeat(300)}x`, baseName: "\uDFFF".repeat(500) })) }),
      recipe({ title: "Zupa 🍲".repeat(40), ingredients: [{ line: "½ 🍲".repeat(100), baseName: "🍲".repeat(100) }] }),
    ];
    const { recipes } = read(hostile);
    expect(recipes).toHaveLength(3);
    for (const draft of recipes) {
      expect(recipeInputSchema.safeParse(cookbookRecipeInput(draft, { book: "Kuchnia próbna", page: draft.page })).success).toBe(true);
      expect(JSON.stringify(draft)).not.toMatch(/\\u0000|\\ud[89ab][0-9a-f]{2}(?!\\udc)/i);
    }
  });
});

describe("cookbook output schema", () => {
  it("requires every field and allows no others, as strict structured outputs need", () => {
    const item = cookbookOutputSchema.properties.recipes.items;
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
    expect(item.additionalProperties).toBe(false);
    const ingredient = item.properties.ingredients.items;
    expect([...ingredient.required].sort()).toEqual(Object.keys(ingredient.properties).sort());
    expect(ingredient.additionalProperties).toBe(false);
  });
});

describe("measures outside the database's units", () => {
  const garlic = read([
    recipe({ title: "Zupa czosnkowa", ingredients: [{ line: "2 ząbki czosnku", baseName: "czosnek" }, { line: "1 pęczek koperku", baseName: "koperek" }] }),
    recipe({ title: "Pieczony czosnek", ingredients: [{ line: "1 główka czosnku", baseName: "czosnek" }, { line: "garść koperku", baseName: "koperek" }] }),
    recipe({ title: "Aioli", ingredients: [{ line: "3 czosnki", baseName: "czosnek" }] }),
  ]).recipes;

  it("never add up on the week's shopping list, nor against the pantry", () => {
    const rows = planWeekShopping(garlic.map((draft, index) => ({
      entryId: `e${index}`, servings: draft.servings, recipeServings: draft.servings, addedToListAt: null,
      ingredients: draft.ingredients.map(({ name, shoppingName, quantity, unit }) => ({ name, shoppingName, quantity, unit, usuallyAtHome: false })),
    })), { pantry: [{ name: "czosnek", unit: null, quantity: 3, packageQuantity: null, packageUnit: null }] });
    expect(rows.map(({ name, needed, toBuy }) => [name, needed, toBuy])).toEqual([
      ["ząbki czosnku", 2, 2],
      ["pęczek koperku", 1, 1],
      ["główka czosnku", 1, 1],
      ["garść koperku", null, null],
      // A plain count keeps its alias and meets the pantry.
      ["czosnek", 3, 0],
    ]);
  });
});

describe("the page to save", () => {
  it("falls back to the draft's page only when none is given; null clears it", () => {
    const draft = one({ page: 3 });
    expect(cookbookRecipeInput(draft).sourcePage).toBe(3);
    expect(cookbookRecipeInput(draft, { page: 42 }).sourcePage).toBe(42);
    expect(cookbookRecipeInput(draft, { page: null }).sourcePage).toBeNull();
    expect(cookbookRecipeInput(draft, { book: "Kuchnia próbna" }).sourceBook).toBe("Kuchnia próbna");
  });
});
