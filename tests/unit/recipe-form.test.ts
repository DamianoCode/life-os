import { describe, expect, it } from "vitest";
import { parseRecipeForm } from "../../src/modules/kitchen/recipe-form";

function recipeForm(fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [field, value] of Object.entries({
    title: " Zupa ", servings: "4", prepMinutes: "", instructions: "", sourceUrl: " ", ...fields,
  })) form.set(field, value);
  return form;
}

describe("recipe form parsing", () => {
  it("uses JSON order, drops unnamed rows and accepts decimal commas", () => {
    const form = recipeForm({
      prepMinutes: "25",
      sourceUrl: " https://example.test/zupa ",
      ingredients: JSON.stringify([
        { name: " Śmietanka ", quantity: "0,125", unit: "l", note: " do zabielenia ", usuallyAtHome: false },
        { name: "  ", quantity: null, unit: null, note: null, usuallyAtHome: false },
        { name: "Sól", quantity: null, unit: null, note: null, usuallyAtHome: true },
      ]),
      ingredientsText: "2 jajka",
    });
    expect(parseRecipeForm(form)).toEqual({
      success: true,
      data: {
        title: "Zupa", servings: 4, prepMinutes: 25, instructions: "", sourceUrl: "https://example.test/zupa", sourceBook: null, sourcePage: null,
        ingredients: [
          { name: "Śmietanka", quantity: 0.125, unit: "l", note: "do zabielenia", usuallyAtHome: false },
          { name: "Sól", quantity: null, unit: null, note: null, usuallyAtHome: true },
        ],
      },
    });
  });

  it.each([undefined, "", " \n "])("parses textarea lines when the JSON field is %j", (json) => {
    const form = recipeForm({ ingredientsText: "- 1,5 kg mąki\n\nSól do smaku" });
    if (json !== undefined) form.set("ingredients", json);
    expect(parseRecipeForm(form)).toEqual({
      success: true,
      data: {
        title: "Zupa", servings: 4, prepMinutes: null, instructions: "", sourceUrl: null, sourceBook: null, sourcePage: null,
        ingredients: [
          { name: "mąki", quantity: 1.5, unit: "kg", note: null, usuallyAtHome: false },
          { name: "Sól", quantity: null, unit: null, note: "do smaku", usuallyAtHome: false },
        ],
      },
    });
  });

  it("treats a JSON empty list as an intentional selection", () => {
    expect(parseRecipeForm(recipeForm({ ingredients: "[]", ingredientsText: "2 jajka" })))
      .toMatchObject({ success: true, data: { ingredients: [] } });
  });

  it.each(["[", "null", "{}"])("reports malformed or non-array JSON %j without falling back to textarea", (ingredients) => {
    expect(parseRecipeForm(recipeForm({ ingredients, ingredientsText: "2 jajka" }))).toEqual({
      success: false,
      fieldErrors: { ingredients: "Nie udało się odczytać listy składników." },
    });
  });

  it("returns field errors for invalid metadata and ingredient rows together", () => {
    const result = parseRecipeForm(recipeForm({
      title: " ",
      servings: "2,5",
      prepMinutes: "1441",
      instructions: "a".repeat(20_001),
      sourceUrl: "ftp://example.test",
      ingredients: JSON.stringify([{ name: "Mąka", quantity: "0,0001", unit: "kg", note: null, usuallyAtHome: false }]),
    }));
    expect(result).toEqual({ success: false, fieldErrors: {
      title: expect.any(String),
      servings: expect.any(String),
      prepMinutes: expect.any(String),
      instructions: expect.any(String),
      sourceUrl: expect.any(String),
      ingredients: expect.any(String),
    } });
  });

  it("reads the cookbook and page, trimmed, and treats blanks as none", () => {
    expect(parseRecipeForm(recipeForm({ sourceBook: "  Kuchnia próbna  ", sourcePage: " 42 " })))
      .toMatchObject({ success: true, data: { sourceBook: "Kuchnia próbna", sourcePage: 42 } });
    expect(parseRecipeForm(recipeForm({ sourceBook: "   ", sourcePage: "" })))
      .toMatchObject({ success: true, data: { sourceBook: null, sourcePage: null } });
  });

  it.each([
    [{ sourceBook: "k".repeat(201) }, "sourceBook"],
    [{ sourcePage: "0" }, "sourcePage"],
    [{ sourcePage: "10001" }, "sourcePage"],
    [{ sourcePage: "4,5" }, "sourcePage"],
  ])("rejects an invalid cookbook source %j", (fields, field) => {
    expect(parseRecipeForm(recipeForm(fields))).toEqual({ success: false, fieldErrors: { [field]: expect.any(String) } });
  });

  it("flags a file used in place of text instead of coercing its metadata", () => {
    const form = recipeForm();
    form.set("ingredients", new File(["[]"], "ingredients.json"));
    expect(parseRecipeForm(form)).toMatchObject({ success: false, fieldErrors: { ingredients: expect.any(String) } });
  });
});
