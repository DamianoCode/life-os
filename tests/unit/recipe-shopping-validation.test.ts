import { describe, expect, it } from "vitest";
import {
  recipeIngredientSchema, recipeInputSchema, shoppingItemInputSchema, updateShoppingItemSchema,
} from "../../src/modules/kitchen/validation";

const ingredient = { name: " Mąka ", quantity: 0.125, unit: "kg" };
const recipe = {
  title: " Zupa ", servings: 4, prepMinutes: 45, instructions: "Zagotuj wodę.",
  sourceUrl: "https://example.test/zupa", ingredients: [ingredient],
};

describe("recipe input", () => {
  it("trims names and accepts optional amounts, units and recipe metadata", () => {
    expect(recipeInputSchema.parse({ ...recipe, prepMinutes: null, sourceUrl: null, ingredients: [
      ingredient, { name: " Sól ", quantity: null, unit: null, usuallyAtHome: true },
    ] })).toMatchObject({
      title: "Zupa", prepMinutes: null, sourceUrl: null,
      ingredients: [
        { name: "Mąka", quantity: 0.125, unit: "kg", usuallyAtHome: false },
        { name: "Sól", quantity: null, unit: null, usuallyAtHome: true },
      ],
    });
  });

  it("rejects out-of-range recipe metadata and non-http sources", () => {
    for (const invalid of [
      { title: " " }, { title: "a".repeat(121) }, { servings: 0 }, { servings: 51 }, { servings: 1.5 },
      { prepMinutes: 0 }, { prepMinutes: 1441 }, { instructions: "a".repeat(20_001) },
      { sourceUrl: "ftp://example.test" }, { sourceUrl: "https:example.test" }, { sourceUrl: "https://example.test/" + "a".repeat(2000) },
    ]) {
      expect(recipeInputSchema.safeParse({ ...recipe, ...invalid }).success).toBe(false);
    }
    expect(recipeInputSchema.safeParse({ ...recipe, sourceUrl: "http://example.test/zupa" }).success).toBe(true);
  });

  it("rejects invalid ingredient amounts, units and notes", () => {
    for (const invalid of [
      { quantity: 0 }, { quantity: -1 }, { quantity: 0.0001 }, { quantity: Infinity }, { quantity: 10_000_000 },
      { unit: "gram" }, { name: " " }, { note: "a".repeat(201) },
    ]) {
      expect(recipeIngredientSchema.safeParse({ ...ingredient, ...invalid }).success).toBe(false);
    }
    expect(recipeIngredientSchema.safeParse({ ...ingredient, quantity: 9_999_999.999 }).success).toBe(true);
  });
});

describe("shopping item input", () => {
  it("accepts a measured or unspecified quantity and allows aisle detection on add", () => {
    expect(shoppingItemInputSchema.parse(ingredient)).toEqual({ name: "Mąka", quantity: 0.125, unit: "kg" });
    expect(shoppingItemInputSchema.parse({ name: "Sól", quantity: null, unit: null, aisle: "suche" }))
      .toEqual({ name: "Sól", quantity: null, unit: null, aisle: "suche" });
  });

  it("requires a known aisle on edits and rejects invalid quantities and units", () => {
    expect(updateShoppingItemSchema.safeParse(ingredient).success).toBe(false);
    expect(updateShoppingItemSchema.safeParse({ ...ingredient, aisle: "nabial" }).success).toBe(true);
    for (const invalid of [{ aisle: "sklep" }, { quantity: -1 }, { quantity: 0.0003 }, { unit: "słoik" }]) {
      expect(shoppingItemInputSchema.safeParse({ ...ingredient, ...invalid }).success).toBe(false);
    }
  });
});
