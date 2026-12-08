import { describe, expect, it } from "vitest";
import {
  parseAddMealPlanEntryForm, parseMealPlanEntryId, parseMoveMealPlanEntryForm, parseUpdateMealPlanEntryForm,
} from "../../src/modules/meal-plan/meal-plan-form";

const id = "550e8400-e29b-41d4-a716-446655440000";
const cell = { day: "2026-12-07", slot: "obiad" };
const householdId = "test_household";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("meal plan forms", () => {
  it("uses service defaults for blank add fields and requires a dish or recipe", () => {
    const defaults = { ...cell, householdId, title: "", servings: "", position: "" };

    expect(parseAddMealPlanEntryForm(form({ ...defaults, recipeId: id }))).toEqual({
      success: true,
      data: { ...cell, householdId, recipeId: id, title: undefined, servings: undefined, position: undefined },
    });
    expect(parseAddMealPlanEntryForm(form({ ...defaults, recipeId: "", title: "  Omlet  ", servings: " 4 ", position: "0" }))).toEqual({
      success: true,
      data: { ...cell, householdId, recipeId: undefined, title: "Omlet", servings: 4, position: 0 },
    });
    expect(parseAddMealPlanEntryForm(form({ ...defaults, recipeId: "" })).success).toBe(false);
    expect(parseAddMealPlanEntryForm(form({ ...cell, householdId, title: "Omlet" })).success).toBe(true);
  });

  it("rejects malformed or out-of-range servings and uploaded files", () => {
    const fields = { ...cell, householdId, title: "Omlet" };
    for (const servings of ["0", "51", "1.5", "2x", "2e0", "0x2"]) {
      expect(parseAddMealPlanEntryForm(form({ ...fields, servings })).success).toBe(false);
    }

    const upload = form(fields);
    upload.set("servings", new File(["2"], "servings.txt"));
    expect(parseAddMealPlanEntryForm(upload).success).toBe(false);
  });

  it("requires a real ISO day, a known meal slot and an integer position when moving", () => {
    const fields = { id, ...cell, position: " 1 " };
    expect(parseMoveMealPlanEntryForm(form(fields))).toEqual({
      success: true,
      data: { id, ...cell, position: 1 },
    });
    expect(parseMoveMealPlanEntryForm(form({ ...fields, position: "-1" }))).toMatchObject({
      success: true,
      data: { position: -1 },
    });
    for (const [field, value] of [
      ["position", ""], ["position", "0.5"], ["position", "2e0"], ["position", "9007199254740992"],
      ["slot", "brunch"], ["day", "2026-02-29"], ["day", "2026-12-07T00:00:00Z"],
    ]) {
      expect(parseMoveMealPlanEntryForm(form({ ...fields, [field]: value })).success).toBe(false);
    }
  });

  it("clears a blank note and distinguishes an omitted title from a blank one", () => {
    expect(parseUpdateMealPlanEntryForm(form({ id, servings: "3", note: "" }))).toEqual({
      success: true,
      data: { id, servings: 3, note: null, title: undefined },
    });
    expect(parseUpdateMealPlanEntryForm(form({ id, servings: "3", title: "  Omlet  ", note: "Na ciepło" }))).toEqual({
      success: true,
      data: { id, servings: 3, title: "Omlet", note: "Na ciepło" },
    });
    expect(parseUpdateMealPlanEntryForm(form({ id, servings: "3" }))).toMatchObject({
      success: true,
      data: { note: undefined },
    });
    expect(parseUpdateMealPlanEntryForm(form({ id, servings: "3", title: "" })).success).toBe(false);
    expect(parseUpdateMealPlanEntryForm(form({ id, servings: "" })).success).toBe(false);
  });

  it("validates the entry ID for deletion", () => {
    expect(parseMealPlanEntryId(form({ id }))).toEqual({ success: true, data: id });
    expect(parseMealPlanEntryId(form({ id: "123" })).success).toBe(false);
    expect(parseMealPlanEntryId(form({})).success).toBe(false);
  });
});
