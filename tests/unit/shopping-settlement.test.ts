import { describe, expect, it } from "vitest";
import { expenseResultState, invalidExpenseState, parseExpenseForm } from "../../src/modules/budget/expense-input";
import {
  addedFieldNames, boughtFieldNames, clearUnsettledNote, itemsAccusative, parseReceiptQuantities, parseReceiptSelection, parseSettlementItems, parseShownBought,
  settlementChoiceValue, settlementConflict, toBuyChoiceValue,
  settlementConflictMessage, settlementMaxItems, settlementTooManyMessage, shownBoughtValue, skippedOnOffer, unsettledItems, unsettledLabel,
} from "../../src/modules/kitchen/settlement";

const milk = "4e910675-59a0-4bdf-9740-fe3bd827ecd5";
const bread = "77f7bf4e-5341-4585-a29f-0132c976b7c5";
const eggs = "0f9d3c1e-2b5a-4f6e-8a7b-9c0d1e2f3a4b";
const expenseId = "5b7c9d1e-3f4a-4b6c-8d0e-1f2a3b4c5d6e";

function expenseForm(fields: Record<string, string>, items: string[] = []) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    householdId: "dom-1", month: "2026-12", requestKey: milk, title: "Zakupy spożywcze", category: "food",
    expenseDate: "2026-12-10", source: "private", payerId: "user-1", amount: "45,20", ...fields,
  })) data.set(key, value);
  for (const item of items) data.append("item", item);
  return data;
}

const at = "2026-12-10T09:15:30.123Z";
const later = "2026-12-10T11:00:00.000Z";
const choice = (id: string, checkedAt = at) => settlementChoiceValue({ id, checkedAt });

describe("choosing the items an expense settles", () => {
  it("reads the ticked items with their tick time, without repeats", () => {
    expect(parseSettlementItems(expenseForm({}, [choice(milk), choice(bread), choice(milk)]))).toEqual({
      success: true, data: [{ id: milk, checkedAt: at }, { id: bread, checkedAt: at }],
    });
  });

  it("takes an empty selection as input and leaves the refusal to the action", () => {
    expect(parseSettlementItems(expenseForm({}))).toEqual({ success: true, data: [] });
  });

  it("refuses values that are not items, and says when there are too many", () => {
    expect(parseSettlementItems(expenseForm({}, ["mleko"]))).toEqual({ success: false, tooMany: false });
    expect(parseSettlementItems(expenseForm({}, [milk]))).toEqual({ success: false, tooMany: false });
    expect(parseSettlementItems(expenseForm({}, [`${milk}@wczoraj`]))).toEqual({ success: false, tooMany: false });
    const many = Array.from({ length: settlementMaxItems + 1 }, (_, index) => choice(`00000000-0000-4000-8000-${String(index).padStart(12, "0")}`));
    expect(parseSettlementItems(expenseForm({}, many))).toEqual({ success: false, tooMany: true });
    expect(settlementTooManyMessage).toContain(`najwyżej ${settlementMaxItems} pozycji`);
  });

  it("offers only bought items without an expense", () => {
    const items = [
      { id: milk, checked: true, settled: false },
      { id: bread, checked: true, settled: true },
      { id: eggs, checked: false, settled: false },
    ];
    expect(unsettledItems(items).map(({ id }) => id)).toEqual([milk]);
  });
});

describe("items left out of the expense", () => {
  it("stay out when the list changes under the sheet", () => {
    expect([...skippedOnOffer(new Set([eggs, bread]), [milk, eggs])]).toEqual([eggs]);
  });

  it("stay out also when nothing is left ticked: a refused save ticks nothing on its own", () => {
    expect([...skippedOnOffer(new Set([eggs]), [eggs])]).toEqual([eggs]);
    expect([...skippedOnOffer(new Set([eggs]), [])]).toEqual([]);
  });
});

describe("a list that changed while the sheet was open", () => {
  const row = (id: string, name: string, checked = true, settled = false, checkedAt = at) =>
    ({ id, name, checked, settled, checkedAt: checked ? new Date(checkedAt) : null });

  it("lets the save go on when every chosen item is still the same purchase and unsettled", () => {
    expect(settlementConflict([{ id: milk, checkedAt: at }], [row(milk, "mleko")])).toBeNull();
  });

  it("names what was deleted, un-ticked, bought again or settled by someone else", () => {
    const conflict = settlementConflict(
      [milk, bread, eggs, expenseId].map((id) => ({ id, checkedAt: at })),
      [row(bread, "chleb", false), row(eggs, "jajka", true, true), row(expenseId, "kawa", true, false, later)],
    );
    expect(conflict).toEqual({ removed: 1, unchecked: ["chleb"], rebought: ["kawa"], settled: ["jajka"], ticked: [], changed: [] });
    expect(settlementConflictMessage(conflict!)).toBe(
      "Lista zmieniła się w międzyczasie: z listy zniknęła 1 pozycja; znów do kupienia: „chleb”; kupione ponownie: „kawa”; "
      + "już z wydatkiem: „jajka”. Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.",
    );
  });

  it("counts removed items in Polish", () => {
    const none = { removed: 0, unchecked: [], rebought: [], settled: [], ticked: [], changed: [] };
    expect(settlementConflictMessage({ ...none, removed: 2 })).toContain("z listy zniknęły 2 pozycje");
    expect(settlementConflictMessage({ ...none, removed: 5 })).toContain("z listy zniknęło 5 pozycji");
    expect(settlementConflictMessage({ ...none, unchecked: ["mleko", "chleb"] })).toContain("znów do kupienia: „mleko”, „chleb”");
  });
});

describe("what a clear confirmation showed", () => {
  it("round-trips the shown items with their settlement", () => {
    const form = new FormData();
    form.append("shown", shownBoughtValue({ id: milk, settled: true }));
    form.append("shown", shownBoughtValue({ id: bread, settled: false }));
    expect(parseShownBought(form)).toEqual({ success: true, data: [{ id: milk, settled: true }, { id: bread, settled: false }] });
    form.append("shown", "mleko:1");
    expect(parseShownBought(form).success).toBe(false);
  });
});

describe("what the list says", () => {
  it("counts the bought items without an expense", () => {
    expect(unsettledLabel(1)).toBe("1 kupiona bez wydatku");
    expect(unsettledLabel(3)).toBe("3 kupione bez wydatku");
    expect(unsettledLabel(5)).toBe("5 kupionych bez wydatku");
    expect(itemsAccusative(1)).toBe("1 pozycję");
    expect(itemsAccusative(22)).toBe("22 pozycje");
    expect(itemsAccusative(12)).toBe("12 pozycji");
  });

  it("warns before clearing bought items that have no expense", () => {
    expect(clearUnsettledNote(3, 0)).toBeNull();
    expect(clearUnsettledNote(3, 2)).toBe("2 z nich bez wydatku.");
    expect(clearUnsettledNote(3, 3)).toBe("Żadna z nich nie ma wydatku.");
    expect(clearUnsettledNote(1, 1)).toBe("Ta pozycja nie ma wydatku.");
  });
});

describe("the expense part of the form", () => {
  it("parses the same fields as Dodaj wydatek", () => {
    expect(parseExpenseForm(expenseForm({}), "2026-12-11")).toEqual({
      ok: true,
      month: "2026-12",
      expense: {
        householdId: "dom-1", requestKey: milk, title: "Zakupy spożywcze", category: "food", expenseDate: "2026-12-10",
        source: "private", payerId: "user-1", amountMinor: 4520n,
      },
    });
  });

  it("keeps the key of a form that saved nothing", () => {
    const input = parseExpenseForm(expenseForm({ amount: "0" }), "2026-12-11");
    expect(input).toEqual({ ok: false, fieldErrors: { amount: "Podaj kwotę większą od zera, np. 12,50." } });
    if (input.ok) throw new Error("expected a refusal");
    expect(invalidExpenseState(input, bread)).toEqual({ fieldErrors: { amount: "Podaj kwotę większą od zera, np. 12,50." }, requestKey: bread });
    expect(parseExpenseForm(expenseForm({ expenseDate: "2026-12-12" }), "2026-12-11")).toMatchObject({ ok: false, fieldErrors: { expenseDate: expect.any(String) } });
  });

  it("gives a saved expense a new key and the shopping notice", () => {
    const { state, revalidate } = expenseResultState("saved", milk, "2026-12", "Zapisano wydatek i rozliczono 2 pozycje.");
    expect(revalidate).toBe(true);
    expect(state).toMatchObject({ notice: "Zapisano wydatek i rozliczono 2 pozycje.", month: "2026-12" });
    expect(state.requestKey).not.toBe(milk);
    expect(expenseResultState("insufficient_pool_balance", milk, "2026-12").state).toMatchObject({ requestKey: milk, error: expect.any(String) });
  });
});

describe("the receipt's quantities of matched items", () => {
  function quantityForm(fields: Record<string, { name?: string; quantity?: string; unit?: string }>) {
    const data = expenseForm({});
    for (const [id, { name = "mleko", quantity, unit }] of Object.entries(fields)) {
      const names = boughtFieldNames(id);
      if (quantity !== undefined || unit !== undefined) data.set(names.name, name);
      if (quantity !== undefined) data.set(names.quantity, quantity);
      if (unit !== undefined) data.set(names.unit, unit);
    }
    return data;
  }

  it("reads the amount and unit of the chosen items only, once each", () => {
    const form = quantityForm({ [milk]: { quantity: "2", unit: "szt" }, [bread]: { quantity: "0,535", unit: "kg" }, [eggs]: { quantity: "10", unit: "szt" } });
    expect(parseReceiptQuantities(form, [milk, bread, milk])).toEqual({
      success: true,
      bought: [{ id: milk, name: "mleko", quantity: 2, unit: "szt" }, { id: bread, name: "mleko", quantity: 0.535, unit: "kg" }],
    });
  });

  it("keeps an amount without a unit and skips an item without fields", () => {
    expect(parseReceiptQuantities(quantityForm({ [milk]: { quantity: "3" }, [bread]: { quantity: "", unit: "" } }), [milk, bread, eggs]))
      .toEqual({ success: true, bought: [{ id: milk, name: "mleko", quantity: 3, unit: null }] });
  });

  it("refuses what the list would refuse, or a unit no receipt gives", () => {
    const refused = (fields: { name?: string; quantity?: string; unit?: string }) => parseReceiptQuantities(quantityForm({ [milk]: fields }), [milk]).success;
    expect(refused({ quantity: "0", unit: "szt" })).toBe(false);
    expect(refused({ quantity: "-2", unit: "szt" })).toBe(false);
    expect(refused({ quantity: "0,5355", unit: "kg" })).toBe(false);
    expect(refused({ quantity: "10000000", unit: "g" })).toBe(false);
    expect(refused({ quantity: "dwa", unit: "szt" })).toBe(false);
    expect(refused({ quantity: "1", unit: "lyzka" })).toBe(false);
    expect(refused({ quantity: "1", unit: "beczka" })).toBe(false);
    expect(refused({ unit: "szt" })).toBe(false);
    expect(refused({ quantity: "9999999,999", unit: "g" })).toBe(true);
    // The name the sheet showed goes with the amount, within the list's limits.
    expect(refused({ name: "", quantity: "2", unit: "szt" })).toBe(false);
    expect(refused({ name: "x".repeat(121), quantity: "2", unit: "szt" })).toBe(false);
    const withoutName = expenseForm({});
    withoutName.set(boughtFieldNames(milk).quantity, "2");
    expect(parseReceiptQuantities(withoutName, [milk]).success).toBe(false);
  });

  it("refuses the receipt's amount for an item renamed to another product since the sheet showed it", () => {
    const row = (name: string) => ({ id: milk, name, checked: true, checkedAt: new Date(at), settled: false });
    const chosen = [{ id: milk, checkedAt: at }];
    // Same tick time, so without the amount the rename alone is no conflict (#51: a bought item may be renamed).
    expect(settlementConflict(chosen, [row("jogurt")])).toBeNull();
    expect(settlementConflict(chosen, [row("jogurt")], [], [], [{ id: milk, name: "mleko" }]))
      .toEqual({ removed: 0, unchecked: [], rebought: [], settled: [], ticked: [], changed: ["jogurt"] });
    // The same product written otherwise, or the sheet already showing the new name (manual confirmation): goes on.
    expect(settlementConflict(chosen, [row("Mleko ")], [], [], [{ id: milk, name: "mleko" }])).toBeNull();
    expect(settlementConflict(chosen, [row("jogurt")], [], [], [{ id: milk, name: "jogurt" }])).toBeNull();
    // Already counted as another change: named once.
    expect(settlementConflict([{ id: milk, checkedAt: later }], [row("jogurt")], [], [], [{ id: milk, name: "mleko" }]))
      .toMatchObject({ rebought: ["jogurt"], changed: [] });
  });
});

describe("the receipt part of the Z paragonu form", () => {
  function receiptForm(buy: string[], added: Record<number, { name?: string; quantity?: string; unit?: string }>, ticked = Object.keys(added)) {
    const data = expenseForm({});
    for (const value of buy) data.append("buy", value);
    for (const index of ticked) data.append("add", index);
    for (const [index, fields] of Object.entries(added)) {
      const names = addedFieldNames(Number(index));
      if (fields.name !== undefined) data.set(names.name, fields.name);
      if (fields.quantity !== undefined) data.set(names.quantity, fields.quantity);
      if (fields.unit !== undefined) data.set(names.unit, fields.unit);
    }
    return data;
  }

  it("reads the items to tick off with their version and the ticked lines to add", () => {
    const parsed = parseReceiptSelection(receiptForm(
      [toBuyChoiceValue({ id: milk, updatedAt: at }), toBuyChoiceValue({ id: milk, updatedAt: at })],
      { 0: { name: "  Baton czekoladowy ", quantity: "2", unit: "szt" }, 3: { name: "Sok", quantity: "", unit: "" }, 5: { name: "Nie zaznaczony" } },
      ["0", "3", "0"],
    ));
    expect(parsed).toEqual({
      success: true,
      toBuy: [{ id: milk, updatedAt: at }],
      added: [{ name: "Baton czekoladowy", quantity: 2, unit: "szt" }, { name: "Sok", quantity: null, unit: null }],
    });
  });

  it("refuses a ticked line without a name, with its own message", () => {
    expect(parseReceiptSelection(receiptForm([], { 0: { name: "   " } }))).toMatchObject({ success: false, emptyName: true });
  });

  it("refuses malformed input as a whole: bad version, index, unit or a name over the list's limit", () => {
    expect(parseReceiptSelection(receiptForm([`${milk}@wczoraj`], {}))).toMatchObject({ success: false, emptyName: false });
    expect(parseReceiptSelection(receiptForm([], { 0: { name: "Sok" } }, ["-1"]))).toMatchObject({ success: false });
    expect(parseReceiptSelection(receiptForm([], { 0: { name: "Sok", unit: "beczka" } }))).toMatchObject({ success: false });
    expect(parseReceiptSelection(receiptForm([], { 0: { name: "x".repeat(121) } }))).toMatchObject({ success: false });
    expect(parseReceiptSelection(receiptForm([], { 0: { name: "Sok", quantity: "-1" } }))).toMatchObject({ success: false });
  });

  it("counts an item to buy that someone deleted, ticked off or edited as a change", () => {
    const toBuyRow = (id: string, name: string, checked = false, updatedAt = at) => ({ id, name, checked, updatedAt: new Date(updatedAt) });
    expect(settlementConflict([], [], [{ id: milk, updatedAt: at }], [toBuyRow(milk, "mleko")])).toBeNull();
    const conflict = settlementConflict([], [], [milk, bread, eggs].map((id) => ({ id, updatedAt: at })),
      [toBuyRow(bread, "chleb", true), toBuyRow(eggs, "jajka", false, later)]);
    expect(conflict).toEqual({ removed: 1, unchecked: [], rebought: [], settled: [], ticked: ["chleb"], changed: ["jajka"] });
    expect(settlementConflictMessage(conflict!)).toBe(
      "Lista zmieniła się w międzyczasie: z listy zniknęła 1 pozycja; już odhaczone przez kogoś: „chleb”; zmienione na liście: „jajka”. "
      + "Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.",
    );
  });
});
