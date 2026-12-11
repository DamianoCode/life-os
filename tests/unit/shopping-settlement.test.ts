import { describe, expect, it } from "vitest";
import { expenseResultState, invalidExpenseState, parseExpenseForm } from "../../src/modules/budget/expense-input";
import {
  clearUnsettledNote, itemsAccusative, parseSettlementItems, settlementConflict, settlementConflictMessage, settlementMaxItems,
  skippedOnOffer, unsettledItems, unsettledLabel,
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

describe("choosing the items an expense settles", () => {
  it("reads the ticked items, without repeats", () => {
    expect(parseSettlementItems(expenseForm({}, [milk, bread, milk]))).toMatchObject({ success: true, data: [milk, bread] });
  });

  it("takes an empty selection as input and leaves the refusal to the action", () => {
    expect(parseSettlementItems(expenseForm({}))).toMatchObject({ success: true, data: [] });
  });

  it("refuses ids that are not items and selections larger than any list", () => {
    expect(parseSettlementItems(expenseForm({}, ["mleko"])).success).toBe(false);
    const many = Array.from({ length: settlementMaxItems + 1 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    expect(parseSettlementItems(expenseForm({}, many)).success).toBe(false);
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

  it("are all ticked again when nothing else is left, e.g. for the second expense", () => {
    expect([...skippedOnOffer(new Set([eggs]), [eggs])]).toEqual([]);
    expect([...skippedOnOffer(new Set([eggs]), [])]).toEqual([]);
  });
});

describe("a list that changed while the sheet was open", () => {
  const row = (id: string, name: string, checked = true, settled: string | null = null) => ({ id, name, checked, expenseId: settled });

  it("lets the save go on when every chosen item is still bought and unsettled", () => {
    expect(settlementConflict([milk, bread], [row(milk, "mleko"), row(bread, "chleb")])).toBeNull();
  });

  it("names what was deleted, un-ticked or settled by someone else", () => {
    const conflict = settlementConflict([milk, bread, eggs], [row(bread, "chleb", false), row(eggs, "jajka", true, expenseId)]);
    expect(conflict).toEqual({ removed: 1, unchecked: ["chleb"], settled: ["jajka"] });
    expect(settlementConflictMessage(conflict!)).toBe(
      "Lista zmieniła się w międzyczasie: z listy zniknęła 1 pozycja; znów do kupienia: „chleb”; już z wydatkiem: „jajka”. "
      + "Nic nie zapisano. Sprawdź zaznaczone pozycje i zapisz jeszcze raz.",
    );
  });

  it("counts removed items in Polish", () => {
    expect(settlementConflictMessage({ removed: 2, unchecked: [], settled: [] })).toContain("z listy zniknęły 2 pozycje");
    expect(settlementConflictMessage({ removed: 5, unchecked: [], settled: [] })).toContain("z listy zniknęło 5 pozycji");
    expect(settlementConflictMessage({ removed: 0, unchecked: ["mleko", "chleb"], settled: [] }))
      .toContain("znów do kupienia: „mleko”, „chleb”");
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
