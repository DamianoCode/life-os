import { describe, expect, it } from "vitest";
import {
  adjustPantryProductSchema, pantryAddInputSchema, savePantryReviewSchema, updatePantryItemSchema,
} from "../../src/modules/pantry/validation";

const id = "6f1f3b1c-2a63-4a9c-9f43-0d3b3e3d5a11";

describe("pantry validation", () => {
  it("trims names and keeps optional fields", () => {
    expect(pantryAddInputSchema.parse({ name: "  Mleko ", quantity: 1.25, unit: "l", expiresOn: "2026-12-31" }))
      .toEqual({ name: "Mleko", quantity: 1.25, unit: "l", expiresOn: "2026-12-31" });
  });

  it.each([
    { name: " ", quantity: 1 },
    { name: "x".repeat(121), quantity: 1 },
    { name: "Mąka", quantity: 0 },
    { name: "Mąka", quantity: 0.0001 },
    { name: "Mąka", quantity: 1.0005 },
    { name: "Mąka", quantity: -1 },
    { name: "Mąka", quantity: Number.NaN },
    { name: "Mąka", quantity: Number.POSITIVE_INFINITY },
    { name: "Mąka", quantity: 10_000_000 },
    { name: "Mąka", quantity: 1, unit: "kilo" },
    { name: "Mąka", quantity: 1, location: "garaz" },
    { name: "Mąka", quantity: 1, expiresOn: "2026-02-30" },
    { name: "Mąka", quantity: 1, expiresOn: "jutro" },
    { name: "Mąka", quantity: 1, expiresOn: "0050-01-01" },
    { name: "Mąka", quantity: 1, expiresOn: "1999-12-31" },
    { name: "Mąka", quantity: 1, expiresOn: "2101-01-01" },
    { name: "Mąka", quantity: 1, extra: true },
  ])("rejects an invalid add %#", (patch) => {
    expect(pantryAddInputSchema.safeParse({ unit: null, expiresOn: null, ...patch }).success).toBe(false);
  });

  it("accepts the edges of the date range", () => {
    for (const expiresOn of ["2000-01-01", "2100-12-31"]) {
      expect(pantryAddInputSchema.safeParse({ name: "Mąka", quantity: 1, unit: null, expiresOn }).success).toBe(true);
    }
  });

  it("allows zero in updates but not in adds, and edits only amount, place and date", () => {
    const base = { location: "szafka", expiresOn: null, expectedRevision: 0 };
    expect(updatePantryItemSchema.parse({ ...base, quantity: 0 }).quantity).toBe(0);
    expect(updatePantryItemSchema.safeParse({ ...base, quantity: -0.001 }).success).toBe(false);
    expect(updatePantryItemSchema.safeParse({ ...base, quantity: 1, expectedRevision: -1 }).success).toBe(false);
    expect(updatePantryItemSchema.safeParse({ ...base, quantity: 1, expectedRevision: 1.5 }).success).toBe(false);
    expect(updatePantryItemSchema.safeParse({ ...base, quantity: 1, name: "Inna" }).success).toBe(false);
  });

  it("requires a non-zero delta", () => {
    expect(adjustPantryProductSchema.parse({ name: "Jajka", unit: "szt", delta: -2 }).delta).toBe(-2);
    expect(adjustPantryProductSchema.safeParse({ name: "Jajka", unit: "szt", delta: 0 }).success).toBe(false);
    expect(adjustPantryProductSchema.safeParse({ name: "Jajka", unit: "szt", delta: 0.0001 }).success).toBe(false);
  });

  it("rejects duplicate change ids in a review", () => {
    const change = { id, quantity: 1, expectedRevision: 0 };
    const requestKey = "f7cc7655-2817-41e6-baf3-e7c41ac9f42a";
    expect(savePantryReviewSchema.safeParse({ requestKey, changes: [change], additions: [] }).success).toBe(true);
    expect(savePantryReviewSchema.safeParse({ requestKey, changes: [change, change], additions: [] }).success).toBe(false);
  });
});
