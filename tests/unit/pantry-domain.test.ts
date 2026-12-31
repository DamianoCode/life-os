import { describe, expect, it } from "vitest";
import { planPantryAdd } from "../../src/modules/pantry/add";
import { planConsumption, planIncrease, stepFor } from "../../src/modules/pantry/consumption";
import { daysUntil, expiryStatus } from "../../src/modules/pantry/expiry";
import { groupPantry, sortBatchesFefo, type PantryBatch } from "../../src/modules/pantry/group";
import { guessLocation } from "../../src/modules/pantry/locations";
import { noPackage } from "../../src/modules/pantry/package";
import { itemKey } from "../../src/modules/kitchen/merge";

let seq = 0;
function batch(over: Partial<PantryBatch> = {}): PantryBatch {
  seq += 1;
  return {
    id: `b${seq}`,
    name: "Mleko",
    quantity: 1,
    unit: "l",
    packageQuantity: null,
    packageUnit: null,
    location: "lodowka",
    expiresOn: null,
    createdAt: new Date(`2026-01-01T00:00:${String(seq % 60).padStart(2, "0")}Z`),
    ...over,
  };
}

describe("locations", () => {
  it("guesses where products live", () => {
    expect(guessLocation("mrożone frytki")).toBe("zamrazarka");
    expect(guessLocation("mleko")).toBe("lodowka");
    expect(guessLocation("kurczak")).toBe("lodowka");
    expect(guessLocation("makaron")).toBe("szafka");
    expect(guessLocation("płyn do naczyń")).toBe("szafka");
  });

  it("steps by unit", () => {
    expect(stepFor("g")).toBe(100);
    expect(stepFor("ml")).toBe(100);
    expect(stepFor("kg")).toBe(0.5);
    expect(stepFor("l")).toBe(0.5);
    expect(stepFor("szt")).toBe(1);
    expect(stepFor("opak")).toBe(1);
    expect(stepFor(null)).toBe(1);
  });
});

describe("expiry", () => {
  const today = "2026-03-10";

  it("counts days, negative in the past", () => {
    expect(daysUntil("2026-03-10", today)).toBe(0);
    expect(daysUntil("2026-03-13", today)).toBe(3);
    expect(daysUntil("2026-03-09", today)).toBe(-1);
  });

  it("crosses month and year boundaries, including leap day", () => {
    expect(daysUntil("2026-04-01", "2026-03-31")).toBe(1);
    expect(daysUntil("2027-01-01", "2026-12-31")).toBe(1);
    expect(daysUntil("2024-03-01", "2024-02-28")).toBe(2);
    expect(daysUntil("2026-03-01", "2026-02-28")).toBe(1);
  });

  it("is not affected by DST changes", () => {
    expect(daysUntil("2026-03-30", "2026-03-28")).toBe(2);
    expect(daysUntil("2026-10-26", "2026-10-24")).toBe(2);
  });

  it("accepts every date the database allows without throwing", () => {
    expect(daysUntil("2000-01-01", "2100-12-31")).toBeLessThan(0);
    expect(expiryStatus("2100-12-31", "2000-01-01")).toBe("ok");
    expect(groupPantry([batch({ expiresOn: "2000-01-01" }), batch({ expiresOn: "2100-12-31" })], "2026-03-10")).toHaveLength(1);
  });

  it("rejects invalid dates", () => {
    expect(() => daysUntil("2026-02-30", today)).toThrow(RangeError);
    expect(() => daysUntil("2026-13-01", today)).toThrow(RangeError);
    expect(() => daysUntil("10.03.2026", today)).toThrow(RangeError);
    expect(() => daysUntil(today, "nope")).toThrow(RangeError);
    expect(() => expiryStatus("2026-02-29", today)).toThrow(RangeError);
  });

  it("classifies status at the boundaries", () => {
    expect(expiryStatus(null, today)).toBe("none");
    expect(expiryStatus("2026-03-09", today)).toBe("expired");
    expect(expiryStatus("2026-03-10", today)).toBe("soon");
    expect(expiryStatus("2026-03-13", today)).toBe("soon");
    expect(expiryStatus("2026-03-14", today)).toBe("week");
    expect(expiryStatus("2026-03-17", today)).toBe("week");
    expect(expiryStatus("2026-03-18", today)).toBe("ok");
  });

  it("classifies across a month boundary", () => {
    expect(expiryStatus("2026-04-02", "2026-03-31")).toBe("soon");
    expect(expiryStatus("2026-01-01", "2025-12-31")).toBe("soon");
    expect(expiryStatus("2025-12-31", "2026-01-01")).toBe("expired");
  });
});

describe("itemKey as product identity", () => {
  it("ignores case and diacritics but not the unit", () => {
    expect(itemKey("Jabłka", "kg")).toBe(itemKey(" jablka ", "kg"));
    expect(itemKey("jablka", "kg")).not.toBe(itemKey("jablka", "szt"));
    expect(itemKey("jablka", null)).not.toBe(itemKey("jablka", "szt"));
  });
});

describe("sortBatchesFefo", () => {
  it("orders by expiry, nulls last, then createdAt, then id", () => {
    const nullOld = batch({ id: "n1", createdAt: new Date("2026-01-01T00:00:00Z") });
    const nullNew = batch({ id: "n2", createdAt: new Date("2026-02-01T00:00:00Z") });
    const late = batch({ id: "late", expiresOn: "2026-06-01" });
    const earlyB = batch({ id: "eb", expiresOn: "2026-05-01", createdAt: new Date("2026-01-05T00:00:00Z") });
    const earlyA = batch({ id: "ea", expiresOn: "2026-05-01", createdAt: new Date("2026-01-05T00:00:00Z") });
    const earlyOlder = batch({ id: "eo", expiresOn: "2026-05-01", createdAt: new Date("2026-01-02T00:00:00Z") });
    const input = [nullNew, late, earlyB, nullOld, earlyA, earlyOlder];
    expect(sortBatchesFefo(input).map((b) => b.id)).toEqual(["eo", "ea", "eb", "late", "n1", "n2"]);
    expect(input[0]).toBe(nullNew);
  });
});

describe("groupPantry", () => {
  const today = "2026-03-10";

  it("groups batches of one product across case, diacritics and spacing; separates units", () => {
    const rows = [
      batch({ id: "1", name: "Jabłka", unit: "kg", quantity: 1 }),
      batch({ id: "2", name: "jablka", unit: "kg", quantity: 0.5 }),
      batch({ id: "3", name: "Jabłka", unit: "szt", quantity: 4 }),
    ];
    const products = groupPantry(rows, today);
    expect(products).toHaveLength(2);
    const kg = products.find((p) => p.unit === "kg");
    expect(kg?.batches).toHaveLength(2);
    expect(kg?.total).toBe(1.5);
  });

  it("sums without float drift", () => {
    const rows = [batch({ quantity: 0.1 }), batch({ quantity: 0.2 })];
    expect(groupPantry(rows, today)[0].total).toBe(0.3);
  });

  it("takes name from the first FEFO batch and nearest expiry from stocked batches only", () => {
    const rows = [
      batch({ id: "a", name: "mleko", expiresOn: "2026-03-20" }),
      batch({ id: "b", name: "Mleko", expiresOn: "2026-03-11" }),
      batch({ id: "c", name: "MLEKO", expiresOn: "2026-03-01", quantity: 0 }),
    ];
    const [product] = groupPantry(rows, today);
    expect(product.name).toBe("MLEKO");
    expect(product.nearestExpiry).toBe("2026-03-11");
    expect(product.status).toBe("soon");
    expect(product.batches.map((b) => b.id)).toEqual(["c", "b", "a"]);
  });

  it("has no nearest expiry when stocked batches have no date", () => {
    const rows = [batch({ quantity: 2 }), batch({ quantity: 0, expiresOn: "2026-03-01" })];
    const [product] = groupPantry(rows, today);
    expect(product.nearestExpiry).toBeNull();
    expect(product.status).toBe("none");
  });

  it("reports an out-of-stock product as none, even with a stale date", () => {
    const [product] = groupPantry([batch({ quantity: 0, expiresOn: "2026-03-01" })], today);
    expect(product.total).toBe(0);
    expect(product.nearestExpiry).toBeNull();
    expect(product.status).toBe("none");
  });

  it("marks expired stock", () => {
    const [product] = groupPantry([batch({ expiresOn: "2026-03-09" })], today);
    expect(product.status).toBe("expired");
  });

  it("uses the location of the first stocked FEFO batch, else of the first batch", () => {
    const stocked = groupPantry(
      [batch({ quantity: 0, location: "inne", expiresOn: "2026-03-01" }), batch({ location: "szafka", expiresOn: "2026-04-01" })],
      today,
    );
    expect(stocked[0].location).toBe("szafka");
    const empty = groupPantry([batch({ quantity: 0, location: "inne" })], today);
    expect(empty[0].location).toBe("inne");
  });

  it("orders products by location, then name in Polish", () => {
    const rows = [
      batch({ name: "Zupa", location: "szafka", unit: null }),
      batch({ name: "Łosoś", location: "lodowka", unit: null }),
      batch({ name: "Lody", location: "zamrazarka", unit: null }),
      batch({ name: "Ser", location: "lodowka", unit: null }),
      batch({ name: "Masło", location: "lodowka", unit: null }),
      batch({ name: "Płyn", location: "inne", unit: null }),
    ];
    expect(groupPantry(rows, today).map((p) => p.name)).toEqual(["Łosoś", "Masło", "Ser", "Lody", "Zupa", "Płyn"]);
  });

  it("keeps the subtype of rows", () => {
    const rows = [{ ...batch(), extra: 7 }];
    expect(groupPantry(rows, today)[0].batches[0].extra).toBe(7);
  });
});

describe("planConsumption", () => {
  it("rejects non-positive amounts", () => {
    expect(() => planConsumption([batch()], 0)).toThrow(RangeError);
    expect(() => planConsumption([batch()], -1)).toThrow(RangeError);
    expect(() => planConsumption([batch()], Number.NaN)).toThrow(RangeError);
  });

  it("takes part of a single batch", () => {
    const b = batch({ quantity: 5 });
    expect(planConsumption([b], 2)).toEqual({ updates: [{ id: b.id, quantity: 3 }], deletes: [], consumed: 2, shortfall: 0 });
  });

  it("takes from the earliest expiry first and leaves untouched batches alone", () => {
    const early = batch({ id: "early", quantity: 3, expiresOn: "2026-03-12" });
    const late = batch({ id: "late", quantity: 3, expiresOn: "2026-03-20" });
    const none = batch({ id: "none", quantity: 3 });
    expect(planConsumption([none, late, early], 2)).toEqual({
      updates: [{ id: "early", quantity: 1 }],
      deletes: [],
      consumed: 2,
      shortfall: 0,
    });
  });

  it("spans two batches, deleting the emptied one", () => {
    const early = batch({ id: "early", quantity: 2, expiresOn: "2026-03-12" });
    const late = batch({ id: "late", quantity: 5, expiresOn: "2026-03-20" });
    expect(planConsumption([late, early], 3)).toEqual({
      updates: [{ id: "late", quantity: 4 }],
      deletes: ["early"],
      consumed: 3,
      shortfall: 0,
    });
  });

  it("spans three batches, ending with null expiry last", () => {
    const a = batch({ id: "a", quantity: 1, expiresOn: "2026-03-12" });
    const b = batch({ id: "b", quantity: 2, expiresOn: "2026-03-14" });
    const c = batch({ id: "c", quantity: 4 });
    expect(planConsumption([c, b, a], 4)).toEqual({
      updates: [{ id: "c", quantity: 3 }],
      deletes: ["a", "b"],
      consumed: 4,
      shortfall: 0,
    });
  });

  it("deletes a batch emptied exactly when another one still has stock", () => {
    const a = batch({ id: "a", quantity: 2, expiresOn: "2026-03-12" });
    const b = batch({ id: "b", quantity: 2 });
    expect(planConsumption([a, b], 2)).toEqual({ updates: [], deletes: ["a"], consumed: 2, shortfall: 0 });
  });

  it("keeps one zero row when everything is consumed", () => {
    const a = batch({ id: "a", quantity: 2, expiresOn: "2026-03-12" });
    const b = batch({ id: "b", quantity: 1, expiresOn: "2026-03-15" });
    const c = batch({ id: "c", quantity: 1 });
    expect(planConsumption([c, b, a], 4)).toEqual({
      updates: [{ id: "c", quantity: 0 }],
      deletes: ["a", "b"],
      consumed: 4,
      shortfall: 0,
    });
  });

  it("zeroes a single batch that is consumed completely", () => {
    const a = batch({ id: "a", quantity: 2 });
    expect(planConsumption([a], 2)).toEqual({ updates: [{ id: "a", quantity: 0 }], deletes: [], consumed: 2, shortfall: 0 });
  });

  it("reports shortfall on over-consumption and never goes negative", () => {
    const a = batch({ id: "a", quantity: 1, expiresOn: "2026-03-12" });
    const b = batch({ id: "b", quantity: 1.5 });
    expect(planConsumption([a, b], 5)).toEqual({
      updates: [{ id: "b", quantity: 0 }],
      deletes: ["a"],
      consumed: 2.5,
      shortfall: 2.5,
    });
  });

  it("handles a product that is already out of stock", () => {
    const a = batch({ id: "a", quantity: 0 });
    expect(planConsumption([a], 1)).toEqual({ updates: [{ id: "a", quantity: 0 }], deletes: [], consumed: 0, shortfall: 1 });
    expect(planConsumption([], 1)).toEqual({ updates: [], deletes: [], consumed: 0, shortfall: 1 });
  });

  it("ignores existing zero rows while stock remains", () => {
    const zero = batch({ id: "z", quantity: 0, expiresOn: "2026-03-01" });
    const a = batch({ id: "a", quantity: 3 });
    expect(planConsumption([zero, a], 1)).toEqual({ updates: [{ id: "a", quantity: 2 }], deletes: [], consumed: 1, shortfall: 0 });
  });

  it("rounds away float drift", () => {
    const a = batch({ id: "a", quantity: 0.3 });
    const plan = planConsumption([a], 0.1);
    expect(plan.updates).toEqual([{ id: "a", quantity: 0.2 }]);
    const b = batch({ id: "b", quantity: 1 });
    expect(planConsumption([b], 0.7).updates).toEqual([{ id: "b", quantity: 0.3 }]);
    const c = batch({ id: "c", quantity: 0.1, expiresOn: "2026-03-12" });
    const d = batch({ id: "d", quantity: 1 });
    const spanning = planConsumption([c, d], 0.3);
    expect(spanning.updates).toEqual([{ id: "d", quantity: 0.8 }]);
    expect(spanning.consumed).toBe(0.3);
  });

  it("works in 0.5 kg steps", () => {
    const a = batch({ id: "a", quantity: 1.5, unit: "kg" });
    expect(planConsumption([a], 0.5).updates).toEqual([{ id: "a", quantity: 1 }]);
    expect(planConsumption([a], 1.5).updates).toEqual([{ id: "a", quantity: 0 }]);
  });
});

describe("planIncrease", () => {
  it("returns null without batches", () => {
    expect(planIncrease([], 1)).toBeNull();
  });

  it("rejects non-positive amounts", () => {
    expect(() => planIncrease([batch()], 0)).toThrow(RangeError);
  });

  it("adds to the undated batch", () => {
    const dated = batch({ id: "d", quantity: 9, expiresOn: "2026-03-12" });
    const none = batch({ id: "n", quantity: 1 });
    expect(planIncrease([dated, none], 1)).toEqual({ id: "n", quantity: 2 });
  });

  it("prefers the larger undated batch, then FEFO order", () => {
    const small = batch({ id: "s", quantity: 1, createdAt: new Date("2026-01-01T00:00:00Z") });
    const large = batch({ id: "l", quantity: 4, createdAt: new Date("2026-02-01T00:00:00Z") });
    expect(planIncrease([small, large], 1)).toEqual({ id: "l", quantity: 5 });
    const first = batch({ id: "f", quantity: 2, createdAt: new Date("2026-01-01T00:00:00Z") });
    const second = batch({ id: "g", quantity: 2, createdAt: new Date("2026-02-01T00:00:00Z") });
    expect(planIncrease([second, first], 1)).toEqual({ id: "f", quantity: 3 });
  });

  it("prefers a batch in stock over an earlier-listed zero placeholder", () => {
    const stocked = batch({ id: "a", quantity: 2, expiresOn: "2026-12-10" });
    const zero = batch({ id: "z", quantity: 0, expiresOn: "2027-01-01" });
    expect(planIncrease([stocked, zero], 1)).toEqual({ id: "a", quantity: 3 });
    expect(planIncrease([zero, stocked], 1)).toEqual({ id: "a", quantity: 3 });
  });

  it("revives a zero placeholder only when the product has no stock", () => {
    const zero = batch({ id: "z", quantity: 0, expiresOn: "2026-11-01" });
    expect(planIncrease([zero], 1)).toEqual({ id: "z", quantity: 1 });
  });

  it("without an undated batch adds to the latest expiry", () => {
    const a = batch({ id: "a", expiresOn: "2026-03-12" });
    const b = batch({ id: "b", expiresOn: "2026-04-12", quantity: 0.1 });
    expect(planIncrease([b, a], 0.2)).toEqual({ id: "b", quantity: 0.3 });
  });
});

describe("planPantryAdd", () => {
  const milk = (over: Partial<PantryBatch> = {}) => batch({ name: "mleko", unit: "l", ...over });

  it("rejects non-positive quantities", () => {
    const item = { name: "mleko", unit: "l" as const, expiresOn: null };
    expect(() => planPantryAdd([], [{ ...item, quantity: 0 }])).toThrow(RangeError);
    expect(() => planPantryAdd([], [{ ...item, quantity: -2 }])).toThrow(RangeError);
  });

  it("a) increases a batch with the same product and expiry, ignoring case and diacritics", () => {
    const existing = milk({ id: "m", quantity: 1, expiresOn: "2026-03-20" });
    const plan = planPantryAdd([existing], [{ name: "Mleko", quantity: 2, unit: "l", expiresOn: "2026-03-20" }]);
    expect(plan).toEqual({ updates: [{ id: "m", quantity: 3 }], inserts: [] });

    const apples = batch({ id: "j", name: "Jabłka", unit: "kg", quantity: 1 });
    const plan2 = planPantryAdd([apples], [{ name: "jablka", quantity: 0.5, unit: "kg", expiresOn: null }]);
    expect(plan2).toEqual({ updates: [{ id: "j", quantity: 1.5 }], inserts: [] });
  });

  it("a) matches null expiry with null expiry only", () => {
    const dated = milk({ id: "d", expiresOn: "2026-03-20" });
    const plan = planPantryAdd([dated], [{ name: "mleko", quantity: 1, unit: "l", expiresOn: null }]);
    expect(plan.updates).toEqual([]);
    expect(plan.inserts).toEqual([{ name: "mleko", quantity: 1, unit: "l", ...noPackage, location: "lodowka", expiresOn: null }]);
  });

  it("a) does not merge different units or different dates", () => {
    const existing = milk({ id: "m", expiresOn: "2026-03-20" });
    const plan = planPantryAdd(
      [existing],
      [
        { name: "mleko", quantity: 1, unit: "szt", expiresOn: "2026-03-20" },
        { name: "mleko", quantity: 1, unit: "l", expiresOn: "2026-03-25" },
      ],
    );
    expect(plan.updates).toEqual([]);
    expect(plan.inserts).toHaveLength(2);
  });

  it("a) rounds float sums", () => {
    const existing = milk({ id: "m", quantity: 0.1 });
    const plan = planPantryAdd([existing], [{ name: "mleko", quantity: 0.2, unit: "l", expiresOn: null }]);
    expect(plan.updates).toEqual([{ id: "m", quantity: 0.3 }]);
  });

  it("b) reuses a zero placeholder, setting quantity and expiry", () => {
    const placeholder = milk({ id: "z", quantity: 0 });
    const plan = planPantryAdd([placeholder], [{ name: "Mleko", quantity: 2, unit: "l", expiresOn: "2026-03-20" }]);
    expect(plan).toEqual({ updates: [{ id: "z", quantity: 2, expiresOn: "2026-03-20" }], inserts: [] });
  });

  it("b) sets the location only when given", () => {
    const placeholder = milk({ id: "z", quantity: 0 });
    const plan = planPantryAdd([placeholder], [{ name: "mleko", quantity: 1, unit: "l", expiresOn: null, location: "szafka" }]);
    expect(plan.updates).toEqual([{ id: "z", quantity: 1, expiresOn: null, location: "szafka" }]);
  });

  it("b) is only used when no batch with the same expiry is in stock (rule a wins)", () => {
    const stock = milk({ id: "s", quantity: 1 });
    const placeholder = milk({ id: "z", quantity: 0, expiresOn: "2026-03-01" });
    const plan = planPantryAdd([placeholder, stock], [{ name: "mleko", quantity: 1, unit: "l", expiresOn: null }]);
    expect(plan.updates).toEqual([{ id: "s", quantity: 2 }]);
  });

  it("b) does not reuse a placeholder of another unit", () => {
    const placeholder = batch({ id: "z", name: "mleko", unit: "szt", quantity: 0 });
    const plan = planPantryAdd([placeholder], [{ name: "mleko", quantity: 1, unit: "l", expiresOn: null }]);
    expect(plan.updates).toEqual([]);
    expect(plan.inserts).toHaveLength(1);
  });

  it("c) inserts with the given location first", () => {
    const plan = planPantryAdd([], [{ name: "  Makaron ", quantity: 2, unit: "opak", expiresOn: null, location: "inne" }]);
    expect(plan.inserts).toEqual([{ name: "Makaron", quantity: 2, unit: "opak", ...noPackage, location: "inne", expiresOn: null }]);
  });

  it("c) falls back to the product's current location, then to a guess", () => {
    const existing = milk({ id: "m", expiresOn: "2026-03-20", location: "szafka" });
    const plan = planPantryAdd(
      [existing],
      [
        { name: "mleko", quantity: 1, unit: "l", expiresOn: "2026-04-01" },
        { name: "mrożone frytki", quantity: 1, unit: "opak", expiresOn: null },
      ],
    );
    expect(plan.inserts.map((i) => i.location)).toEqual(["szafka", "zamrazarka"]);
  });

  it("merges duplicates inside incoming into one insert", () => {
    const plan = planPantryAdd(
      [],
      [
        { name: "Mleko", quantity: 0.1, unit: "l", expiresOn: null },
        { name: "mleko", quantity: 0.2, unit: "l", expiresOn: null },
        { name: "mleko", quantity: 1, unit: "l", expiresOn: "2026-03-20" },
      ],
    );
    expect(plan.updates).toEqual([]);
    expect(plan.inserts).toEqual([
      { name: "Mleko", quantity: 0.3, unit: "l", ...noPackage, location: "lodowka", expiresOn: null },
      { name: "mleko", quantity: 1, unit: "l", ...noPackage, location: "lodowka", expiresOn: "2026-03-20" },
    ]);
  });

  it("accumulates into one update per existing batch", () => {
    const existing = milk({ id: "m", quantity: 1 });
    const plan = planPantryAdd(
      [existing],
      [
        { name: "mleko", quantity: 1, unit: "l", expiresOn: null },
        { name: "MLEKO", quantity: 0.5, unit: "l", expiresOn: null },
      ],
    );
    expect(plan.updates).toEqual([{ id: "m", quantity: 2.5 }]);
  });

  it("reuses a placeholder once, then merges later duplicates into it", () => {
    const placeholder = milk({ id: "z", quantity: 0 });
    const plan = planPantryAdd(
      [placeholder],
      [
        { name: "mleko", quantity: 1, unit: "l", expiresOn: "2026-03-20" },
        { name: "mleko", quantity: 2, unit: "l", expiresOn: "2026-03-20" },
        { name: "mleko", quantity: 4, unit: "l", expiresOn: "2026-03-25" },
      ],
    );
    expect(plan.updates).toEqual([{ id: "z", quantity: 3, expiresOn: "2026-03-20" }]);
    expect(plan.inserts).toEqual([{ name: "mleko", quantity: 4, unit: "l", ...noPackage, location: "lodowka", expiresOn: "2026-03-25" }]);
  });
});
