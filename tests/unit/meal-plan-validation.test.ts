import { describe, expect, it } from "vitest";
import {
  addMealPlanEntrySchema, mealPlanDaySchema, mealPlanEntryIdsSchema, mealPlanRangeSchema,
  moveMealPlanEntrySchema, updateMealPlanEntrySchema,
} from "../../src/modules/meal-plan/validation";

const id = "550e8400-e29b-41d4-a716-446655440000";
const cell = { day: "2026-12-07", slot: "obiad" } as const;

describe("meal plan validation", () => {
  it("validates real calendar dates within the supported bounds", () => {
    for (const day of ["2000-01-01", "2024-02-29", "2100-12-31"]) {
      expect(mealPlanDaySchema.parse(day)).toBe(day);
    }
    for (const day of ["1999-12-31", "2101-01-01", "2100-02-29", "2026-2-01", "2026-12-07T00:00:00Z"]) {
      expect(mealPlanDaySchema.safeParse(day).success).toBe(false);
    }
  });

  it("accepts up to 42 inclusive days, including across daylight saving time", () => {
    const from = "2026-03-01";
    for (const to of [from, "2026-04-11"]) {
      expect(mealPlanRangeSchema.safeParse({ from, to }).success).toBe(true);
    }
    for (const to of ["2026-04-12", "2026-02-28"]) {
      expect(mealPlanRangeSchema.safeParse({ from, to }).success).toBe(false);
    }
  });

  it("requires a recipe UUID or a nonblank title and trims free titles", () => {
    expect(addMealPlanEntrySchema.parse({ ...cell, title: " Resztki " }).title).toBe("Resztki");
    expect(addMealPlanEntrySchema.safeParse({ ...cell, recipeId: id }).success).toBe(true);
    for (const input of [{}, { recipeId: "foreign" }, { title: " \t" }, { title: "x".repeat(121) }]) {
      expect(addMealPlanEntrySchema.safeParse({ ...cell, ...input }).success).toBe(false);
    }
  });

  it("validates meal slots, integer positions, servings, notes and IDs", () => {
    expect(moveMealPlanEntrySchema.safeParse({ ...cell, id, position: 0 }).success).toBe(true);
    expect(moveMealPlanEntrySchema.safeParse({ ...cell, id, slot: "brunch", position: 0 }).success).toBe(false);
    expect(moveMealPlanEntrySchema.safeParse({ ...cell, id, position: 0.5 }).success).toBe(false);
    expect(mealPlanEntryIdsSchema.safeParse([id, "bad-id"]).success).toBe(false);
    expect(updateMealPlanEntrySchema.safeParse({ id, servings: 1, note: null }).success).toBe(true);
    expect(updateMealPlanEntrySchema.safeParse({ id, servings: 50, note: "x".repeat(200) }).success).toBe(true);
    expect(updateMealPlanEntrySchema.safeParse({ id, servings: 2, note: "x".repeat(201) }).success).toBe(false);
    for (const servings of [0, 51, 2.5, "2"]) {
      expect(updateMealPlanEntrySchema.safeParse({ id, servings }).success).toBe(false);
    }
  });
});
