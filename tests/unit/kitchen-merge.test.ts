import { describe, expect, it } from "vitest";
import { addQuantities, itemNameKey, mergeIntoList, normalizeItemName, type ExistingListItem } from "../../src/modules/kitchen/merge";

describe("item names", () => {
  it("normalizes for display: trimmed, single spaces, lowercase with diacritics", () => {
    expect(normalizeItemName("  Mąka   Pszenna ")).toBe("mąka pszenna");
    expect(normalizeItemName("ŁOSOŚ")).toBe("łosoś");
  });

  it("compares without diacritics", () => {
    expect(itemNameKey("Mąka")).toBe("maka");
    expect(itemNameKey("łosoś")).toBe(itemNameKey("LOSOS"));
    expect(itemNameKey("Żółty ser")).toBe("zolty ser");
  });
});

describe("addQuantities", () => {
  it("adds known amounts without float noise", () => {
    expect(addQuantities(0.1, 0.2)).toBe(0.3);
    expect(addQuantities(200, 300)).toBe(500);
  });

  it("keeps the known amount when the other is unspecified", () => {
    expect(addQuantities(3, null)).toBe(3);
    expect(addQuantities(null, 2)).toBe(2);
    expect(addQuantities(null, null)).toBeNull();
  });
});

describe("mergeIntoList", () => {
  const existing: ExistingListItem[] = [
    { id: "milk", name: "Mleko", quantity: 1, unit: "l", checked: false },
    { id: "flour-kg", name: "mąka", quantity: 1, unit: "kg", checked: false },
    { id: "eggs-bought", name: "jajka", quantity: 10, unit: null, checked: true },
    { id: "salt", name: "sól", quantity: null, unit: null, checked: false },
    { id: "butter", name: "masło", quantity: 200, unit: "g", checked: false },
  ];

  it("adds to an unchecked item with the same name and unit", () => {
    expect(mergeIntoList(existing, [{ name: " mleko ", quantity: 2, unit: "l" }])).toEqual({
      updates: [{ id: "milk", quantity: 3 }], inserts: [],
    });
  });

  it("ignores case and diacritics when matching", () => {
    expect(mergeIntoList(existing, [{ name: "MAKA", quantity: 0.5, unit: "kg" }]).updates).toEqual([{ id: "flour-kg", quantity: 1.5 }]);
  });

  it("keeps different units apart", () => {
    expect(mergeIntoList(existing, [{ name: "mąka", quantity: 200, unit: "g" }])).toEqual({
      updates: [], inserts: [{ name: "mąka", quantity: 200, unit: "g" }],
    });
    expect(mergeIntoList(existing, [{ name: "mleko", quantity: 500, unit: "ml" }]).inserts).toHaveLength(1);
  });

  it("does not add to items already bought", () => {
    expect(mergeIntoList(existing, [{ name: "jajka", quantity: 6, unit: null }])).toEqual({
      updates: [], inserts: [{ name: "jajka", quantity: 6, unit: null }],
    });
  });

  it("treats an unspecified amount as unknown, not as zero: the known amount stays", () => {
    // "sól" unspecified + 1 łyżeczka? different unit → separate. Same unit null: the known number wins.
    expect(mergeIntoList(existing, [{ name: "sól", quantity: 5, unit: null }]).updates).toEqual([{ id: "salt", quantity: 5 }]);
    // An unspecified amount merged into a known one changes nothing, and is not inserted either.
    expect(mergeIntoList(existing, [{ name: "masło", quantity: null, unit: "g" }])).toEqual({ updates: [], inserts: [] });
  });

  it("merges duplicates within incoming, keeping the first name and the first aisle given", () => {
    expect(mergeIntoList([], [
      { name: "Cebula", quantity: 1, unit: null },
      { name: "pomidory", quantity: 500, unit: "g", aisle: "warzywa-owoce" },
      { name: "cebula", quantity: 2, unit: null, aisle: "warzywa-owoce" },
      { name: "cebula", quantity: null, unit: null, aisle: "inne" },
    ])).toEqual({
      updates: [],
      inserts: [
        { name: "Cebula", quantity: 3, unit: null, aisle: "warzywa-owoce" },
        { name: "pomidory", quantity: 500, unit: "g", aisle: "warzywa-owoce" },
      ],
    });
  });

  it("sums several incoming items into one existing update", () => {
    expect(mergeIntoList(existing, [
      { name: "masło", quantity: 50, unit: "g" },
      { name: "chleb", quantity: 1, unit: null },
      { name: "Masło", quantity: 100, unit: "g" },
    ])).toEqual({ updates: [{ id: "butter", quantity: 350 }], inserts: [{ name: "chleb", quantity: 1, unit: null }] });
  });

  it("merges into the first of several matching unchecked items", () => {
    const twice: ExistingListItem[] = [
      { id: "a", name: "ryż", quantity: 1, unit: "opak", checked: false },
      { id: "b", name: "Ryż", quantity: 2, unit: "opak", checked: false },
    ];
    expect(mergeIntoList(twice, [{ name: "ryż", quantity: 1, unit: "opak" }]).updates).toEqual([{ id: "a", quantity: 2 }]);
  });

  it("keeps extra fields of incoming items and does not change the input", () => {
    const incoming = [{ name: "kawa", quantity: 1, unit: "opak" as const, recipeId: "r1" }];
    const result = mergeIntoList(existing, incoming);
    expect(result.inserts).toEqual([{ name: "kawa", quantity: 1, unit: "opak", recipeId: "r1" }]);
    expect(result.inserts[0]).not.toBe(incoming[0]);
  });

  it("returns nothing for nothing", () => {
    expect(mergeIntoList(existing, [])).toEqual({ updates: [], inserts: [] });
  });
});
