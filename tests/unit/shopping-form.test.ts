import { describe, expect, it } from "vitest";
import {
  parseRecipeToListForm, parseShoppingCheckForm, parseShoppingEditForm, parseShoppingHouseholdId,
  parseShoppingItemId, parseShoppingTextForm,
} from "../../src/modules/kitchen/shopping-form";

const id = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";
const ingredientId = "77f7bf4e-5341-4585-a29f-0132c976b7c5";
const selection = { ingredientId, name: " Mąka ", quantity: 0.125, unit: "kg", rememberName: true };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("shopping form parsing", () => {
  it("parses a quick-add line and a multi-line paste with a decimal comma", () => {
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text: "mleko 1 l" }))).toMatchObject({
      success: true, data: { householdId: "dom-1", items: [{ name: "mleko", quantity: 1, unit: "l" }] },
    });
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text: "- 1,5 kg mąki\n\nSól do smaku" })))
      .toMatchObject({ success: true, data: { items: [
        { name: "mąki", quantity: 1.5, unit: "kg" },
        { name: "Sól", quantity: null, unit: null },
      ] } });
  });

  it("rejects a blank paste, a bare bullet and a missing household", () => {
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text: "  \n " })).success).toBe(false);
    expect(parseShoppingTextForm(form({ householdId: "dom-1", text: "-" })).success).toBe(false);
    expect(parseShoppingTextForm(form({ text: "Mleko" })).success).toBe(false);
  });

  it("reads submitted servings and selected recipe ingredients without rescaling them", () => {
    const result = parseRecipeToListForm(form({ householdId: "dom-1", recipeId: id, servings: "5", items: JSON.stringify([selection]) }));
    expect(result).toMatchObject({
      success: true,
      data: { householdId: "dom-1", recipeId: id, servings: 5, items: [{ ...selection, name: "Mąka" }] },
    });
  });

  it("rejects bad JSON, invalid quantities and duplicate ingredient ids", () => {
    for (const items of [
      "[", "null", "[]",
      JSON.stringify([{ ...selection, quantity: -1 }]),
      JSON.stringify([{ ...selection, rememberName: "false" }]),
      JSON.stringify([selection, { ...selection, ingredientId: ingredientId.toUpperCase() }]),
    ]) {
      expect(parseRecipeToListForm(form({ householdId: "dom-1", recipeId: id, servings: "5", items })).success).toBe(false);
    }
    expect(parseRecipeToListForm(form({
      householdId: "dom-1", recipeId: id, servings: "0", items: JSON.stringify([selection]),
    })).success).toBe(false);
  });

  it("only accepts explicit checkbox states", () => {
    expect(parseShoppingCheckForm(form({ id, checked: "true" }))).toMatchObject({ success: true, data: { id, checked: true } });
    expect(parseShoppingCheckForm(form({ id, checked: "false" }))).toMatchObject({ success: true, data: { id, checked: false } });
    expect(parseShoppingCheckForm(form({ id, checked: "on" })).success).toBe(false);
    expect(parseShoppingCheckForm(form({ id })).success).toBe(false);
  });

  it("normalizes an edit with a decimal comma or blank quantity and unit", () => {
    const fields = { id, name: " Mąka ", aisle: "suche" };
    expect(parseShoppingEditForm(form({ ...fields, quantity: "1,25", unit: "kg" }))).toMatchObject({
      success: true, data: { id, name: "Mąka", quantity: 1.25, unit: "kg", aisle: "suche" },
    });
    expect(parseShoppingEditForm(form({ ...fields, quantity: "", unit: "" }))).toMatchObject({
      success: true, data: { quantity: null, unit: null },
    });
    expect(parseShoppingEditForm(form({ ...fields, quantity: "1,2,5", unit: "kg" })).success).toBe(false);
    expect(parseShoppingEditForm(form({ ...fields, quantity: "1", unit: "kg", aisle: "sklep" })).success).toBe(false);
  });

  it("validates the targets of item deletion and clearing a household list", () => {
    expect(parseShoppingItemId(form({ id })).data).toBe(id);
    expect(parseShoppingItemId(form({ id: "missing" })).success).toBe(false);
    expect(parseShoppingHouseholdId(form({ householdId: "dom-1" })).data).toBe("dom-1");
    expect(parseShoppingHouseholdId(form({ householdId: "dom 1" })).success).toBe(false);
  });
});
