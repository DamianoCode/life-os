import { describe, expect, it } from "vitest";
import {
  parsePantryAdjustForm, parsePantryItemId, parsePantryReviewForm, parsePantryTextForm, parsePantryToShoppingForm,
  parsePantryUpdateForm,
} from "../../src/modules/pantry/pantry-form";

const householdId = "dom-1";
const id = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("pantry form parsing", () => {
  it("reads a single line and treats blank expiry and location as defaults", () => {
    expect(parsePantryTextForm(form({ householdId, text: "jajka 10", expiresOn: "", location: "" })))
      .toMatchObject({
        success: true,
        data: { householdId, items: [{ name: "jajka", quantity: 10, unit: null, expiresOn: null }] },
      });
    expect(parsePantryTextForm(form({ householdId, text: "mleko 2 l" })).data?.items)
      .toEqual([{ name: "mleko", quantity: 2, unit: "l", expiresOn: null }]);
  });

  it("applies the expiry and location to every line and defaults missing amounts to one", () => {
    const expiresOn = "2027-01-15";
    const location = "szafka";
    const text = "mleko 0,5 l\r\n\r\n- sól do smaku\r\n• szczypta pieprzu";
    expect(parsePantryTextForm(form({ householdId, text, expiresOn, location })).data?.items).toEqual([
      { name: "mleko", quantity: 0.5, unit: "l", expiresOn, location },
      { name: "sól", quantity: 1, unit: null, expiresOn, location },
      { name: "pieprzu", quantity: 1, unit: "szczypta", expiresOn, location },
    ]);
  });

  it.each([
    "", "  \n ", "-", "200 g", "jajka 0", "-2 jajka", "mleko -1 l", "1/0 l mleka", "mleko 10000000 l", "jajka 10\nmleko 0 l",
  ])(
    "rejects a paste with no product or an invalid amount (%j)",
    (text) => expect(parsePantryTextForm(form({ householdId, text })).success).toBe(false),
  );

  it("validates the shared add fields", () => {
    expect(parsePantryTextForm(form({ text: "jajka" })).success).toBe(false);
    expect(parsePantryTextForm(form({ householdId, text: "jajka", expiresOn: "2027-02-29" })).success).toBe(false);
    expect(parsePantryTextForm(form({ householdId, text: "jajka", location: "garaż" })).success).toBe(false);
  });

  it.each([["", "up", null, 1], ["g", "down", "g", -100], ["l", "up", "l", 0.5]])(
    "uses the step for unit %j in direction %j",
    (unit, direction, expectedUnit, delta) => {
      expect(parsePantryAdjustForm(form({ householdId, name: " Mleko ", unit, direction })).data)
        .toEqual({ householdId, name: "Mleko", unit: expectedUnit, delta });
    },
  );

  it("requires a supported direction and a valid product", () => {
    const fields = { householdId, name: "Mleko", unit: "l" };
    expect(parsePantryAdjustForm(form(fields)).success).toBe(false);
    expect(parsePantryAdjustForm(form({ ...fields, direction: "1" })).success).toBe(false);
    expect(parsePantryAdjustForm(form({ ...fields, unit: "litr", direction: "up" })).success).toBe(false);
  });

  it("reads decimal and zero quantities, valid locations and integer revisions", () => {
    const fields = { id, location: "lodowka", expiresOn: "", expectedRevision: " 0 " };
    expect(parsePantryUpdateForm(form({ ...fields, quantity: "1,25" })).data)
      .toEqual({ id, quantity: 1.25, location: "lodowka", expiresOn: null, expectedRevision: 0 });
    expect(parsePantryUpdateForm(form({ ...fields, quantity: "0", expectedRevision: "12" })).data)
      .toMatchObject({ quantity: 0, expectedRevision: 12 });
  });

  it("rejects malformed or missing revisions and invalid batch values", () => {
    const fields = { id, quantity: "1", location: "lodowka", expiresOn: "" };
    expect(parsePantryUpdateForm(form(fields)).success).toBe(false);
    for (const expectedRevision of ["", "-1", "1,5", "1.0", "1e2", "9007199254740992"]) {
      expect(parsePantryUpdateForm(form({ ...fields, expectedRevision })).success).toBe(false);
    }
    for (const changes of [{ quantity: "" }, { quantity: "-1" }, { quantity: "1,0001" }, { location: "" }, { id: "missing" }]) {
      expect(parsePantryUpdateForm(form({ ...fields, expectedRevision: "0", ...changes })).success).toBe(false);
    }
  });

  it("normalizes the deletion id and the product sent to the shopping list", () => {
    expect(parsePantryItemId(form({ id: id.toUpperCase() })).data).toBe(id);
    expect(parsePantryItemId(form({})).success).toBe(false);
    expect(parsePantryToShoppingForm(form({ householdId, name: " Jajka ", unit: "" })).data)
      .toEqual({ householdId, name: "Jajka", unit: null });
    expect(parsePantryToShoppingForm(form({ householdId, name: "", unit: "" })).success).toBe(false);
  });
});

describe("pantry review form parsing", () => {
  const requestKey = "f7cc7655-2817-41e6-baf3-e7c41ac9f42a";
  const fields = { householdId, requestKey };

  it("keeps only changed quantities and supports decimal commas and zero", () => {
    const zeroedId = "dc073d69-81d9-4cfd-a267-3f84518f095a";
    const unchangedId = "e194d093-e8e9-4e84-ac55-f63786f148ad";
    const blankId = "0dfa30d0-5fa8-4bc3-afe8-ad1d9a14af16";
    expect(parsePantryReviewForm(form({
      ...fields,
      [`q_${id}`]: "1,25", [`orig_${id}`]: "1", [`rev_${id}`]: " 9 ",
      [`q_${zeroedId}`]: "0", [`orig_${zeroedId}`]: "1", [`rev_${zeroedId}`]: "1",
      [`q_${unchangedId}`]: "2,50", [`orig_${unchangedId}`]: "2.5", [`rev_${unchangedId}`]: "1",
      [`q_${blankId}`]: " ", [`orig_${blankId}`]: "12", [`rev_${blankId}`]: "1",
    })).data).toEqual({
      ...fields,
      changes: [
        { id, quantity: 1.25, expectedRevision: 9 },
        { id: zeroedId, quantity: 0, expectedRevision: 1 },
      ],
      additions: [],
    });
  });

  it.each(["", "-1", "1.5", "1e2", "9007199254740992"])("rejects a bad revision (%j)", (revision) => {
    expect(parsePantryReviewForm(form({
      ...fields, [`q_${id}`]: "1", [`orig_${id}`]: "2", [`rev_${id}`]: revision,
    })).success).toBe(false);
  });

  it("requires a UUID request key and a valid original quantity", () => {
    expect(parsePantryReviewForm(form({ ...fields, requestKey: "bad" })).success).toBe(false);
    expect(parsePantryReviewForm(form({
      ...fields, [`q_${id}`]: "1", [`orig_${id}`]: "", [`rev_${id}`]: "1",
    })).success).toBe(false);
  });

  it("parses additions by line, with no expiry and the usual location defaults", () => {
    expect(parsePantryReviewForm(form({ ...fields, additions: "jajka 10\r\n\r\nmleko 0,5 l\nSól" })).data)
      .toEqual({ ...fields, changes: [], additions: [
        { name: "jajka", quantity: 10, unit: null, expiresOn: null },
        { name: "mleko", quantity: 0.5, unit: "l", expiresOn: null },
        { name: "Sól", quantity: 1, unit: null, expiresOn: null },
      ] });
    expect(parsePantryReviewForm(form({ ...fields, additions: " \n " })).data?.additions).toEqual([]);
  });

  it.each(["jajka 10\nmleko 0 l", "-2 jajka", "-", "200 g"])("rejects invalid additions (%j)", (additions) => {
    expect(parsePantryReviewForm(form({ ...fields, additions })).success).toBe(false);
  });
});
