import { describe, expect, it } from "vitest";
import { cardSummary } from "../../src/app/_capture/capture-text";
import { cardsFrom, changeCard, isShared, marksOf, problemOf, saveEntryOf, savedHref, shoppingItemOf, type CaptureCard } from "../../src/modules/capture/cards";
import { captureDraftKey, clearCaptureData, emptyDraft, hasCaptureData, parseDraft, rememberedSource, rememberSource, writeDraft } from "../../src/modules/capture/draft";
import { defaultReminder, noReminder } from "../../src/modules/notifications/reminder";
import { emptyProposal, type Proposal } from "../../src/modules/capture/types";
import { exampleContext } from "../../scripts/capture-examples";

const { today, people } = exampleContext;
const card = (values: Partial<Proposal & { person: string }> = {}, change: Partial<CaptureCard> = {}): CaptureCard =>
  ({ ...cardsFrom([{ ...emptyProposal, text: "Paczka", ...values }], { newId: () => "id", source: "", people })[0], ...change });
const at = { today, householdId: "dom" };

describe("cards", () => {
  it("match the model's name to a member, and keep a stranger's in the text", () => {
    expect(card({ person: "Ania" })).toMatchObject({ personId: "ania", text: "Paczka" });
    expect(card({ person: "Zosia" })).toMatchObject({ personId: "", text: "Zosia: Paczka" });
  });
  it("start shared, unless the text or the view says private", () => {
    const inPrivateView = (values: Partial<Proposal>) => cardsFrom([{ ...emptyProposal, text: "Paczka", ...values }], { newId: () => "id", source: "", people, privateView: true })[0];
    expect(isShared(card(), true)).toBe(true);
    expect(isShared(card(), false)).toBe(false);
    expect(isShared(card({ private: true }), true)).toBe(false);
    expect(isShared(card({ kind: "event", private: true }), true)).toBe(false);
    expect(isShared(inPrivateView({}), true)).toBe(false);
    expect(isShared(changeCard(inPrivateView({ kind: "shopping" }), { kind: "task" }, today), true)).toBe(false);
    expect(isShared(inPrivateView({ kind: "event" }), true)).toBe(true);
    expect(isShared(inPrivateView({ personId: "ania" }), true)).toBe(true);
    expect(isShared(card({ kind: "event" }), true)).toBe(true);
    expect(isShared(card({ personId: "ania" }), true)).toBe(true);
    expect(isShared(card({ kind: "event" }), false)).toBe(false);
    expect(isShared(card({ kind: "event" }, { shared: false }), true)).toBe(false);
  });
  it("from a draft saved before that stay as they were shown", () => {
    const old = { shared: null };
    expect(isShared(card({}, old), true)).toBe(false);
    expect(isShared(card({ personId: "ania" }, old), true)).toBe(true);
    expect(isShared(card({ kind: "event" }, old), true)).toBe(true);
  });
  it("name another year, except for tomorrow on New Year's Eve", () => {
    const said = (day: string) => cardSummary(card({ day }), { today: "2026-12-31", people, shared: true });
    expect(said("2027-01-01")).toBe("Jutro");
    expect(said("2027-01-02")).toContain("2027");
  });
  it("never guess who pays", () => {
    const expense = card({ kind: "expense", amount: "45", day: today });
    expect(expense.source).toBe("");
    expect(problemOf(expense, { today, household: true })).toMatchObject({ field: "source" });
  });
  it("lose nothing when the kind changes, and count a touched field as checked", () => {
    const guessed = card({ kind: "task", text: "Kino", time: "20:00", unsure: ["kind", "time"] });
    const event = changeCard(guessed, { kind: "event" }, today);
    expect(event).toMatchObject({ kind: "event", text: "Kino", time: "20:00", day: today, unsure: ["time"] });
    expect(marksOf(changeCard(event, { kind: "shopping" }, today))).toEqual([]);
    expect(changeCard(event, { time: "19:00" }, today).unsure).toEqual([]);
  });
  it("move a weekly repeat with its day", () => {
    const weekly = card({ day: today, repeat: { frequency: "weekly", interval: 1, weekdays: [3], monthlyMode: null, until: null, count: null } });
    expect(changeCard(weekly, { day: "2027-01-08" }, today).repeat?.weekdays).toEqual([5]);
  });
  it("say what is missing", () => {
    const field = (value: CaptureCard, household = true) => problemOf(value, { today, household })?.field;
    expect(field(card({ text: " " }))).toBe("text");
    expect(field(card({ time: "10:00" }))).toBe("day");
    expect(field(card({ kind: "event" }))).toBe("day");
    expect(field(card({ kind: "event", day: today, time: "12:00", endTime: "11:00" }))).toBe("endTime");
    expect(field(card({ kind: "expense", amount: "0" }))).toBe("amount");
    expect(field(card({ kind: "expense", amount: "5", day: "2027-02-01" }, { source: "pool" }))).toBe("day");
    expect(field(card({ kind: "shopping" }, { quantity: "dwa" }))).toBe("quantity");
    expect(field(card({ kind: "pantry" }, { quantity: "0" }))).toBe("quantity");
    expect(problemOf(card({ kind: "shopping" }), { today, household: false })?.message).toContain("gospodarstwo");
    expect(problemOf(card(), { today, household: true })).toBeUndefined();
  });
  it("carry a package size to the pantry, and only there", () => {
    const rice = card({ kind: "pantry", text: "ryż", quantity: 2, unit: "opak", packageQuantity: 1.5, packageUnit: "kg" });
    expect(cardSummary(rice, { today, people, shared: true })).toBe("2 opak. po 1,5 kg");
    expect(saveEntryOf(rice, at)?.data).toMatchObject({ quantity: 2, unit: "opak", packageQuantity: 1.5, packageUnit: "kg" });
    // Counted in kilograms there is no package, whatever was typed before.
    expect(saveEntryOf({ ...rice, unit: "kg" }, at)?.data).not.toHaveProperty("packageQuantity");
    const problem = (change: Partial<CaptureCard>) => problemOf({ ...rice, ...change }, { today, household: true })?.field;
    expect([problem({}), problem({ packageQuantity: "" }), problem({ packageUnit: "" }), problem({ packageQuantity: "dużo" }), problem({ packageQuantity: "0" })])
      .toEqual([undefined, undefined, "package", "package", "package"]);
    // A draft from before there were sizes.
    const { packageQuantity: _, packageUnit: __, ...old } = rice;
    expect(problemOf(old, { today, household: true })).toBeUndefined();
    expect(saveEntryOf(old, at)?.data).not.toHaveProperty("packageQuantity");
  });
  it("become the fields of each module's form", () => {
    expect(saveEntryOf(card({ personId: "ania", day: today }), at)?.data).toMatchObject({ scope: "household", householdId: "dom", assignedUserId: "ania", plannedFor: today });
    expect(saveEntryOf(card({ private: true }), at)?.data).not.toHaveProperty("householdId");
    // An hour reminds as in the module's own form; without one there is nothing to remind of.
    expect(saveEntryOf(card(), at)?.data).not.toHaveProperty("reminder");
    expect(saveEntryOf(card({ day: today, time: "10:00" }), at)?.data).toMatchObject({ reminder: defaultReminder.task });
    expect(saveEntryOf(card({ kind: "event", day: today, time: "10:00" }), at)?.data).toMatchObject({ reminder: defaultReminder.event });
    expect(saveEntryOf(card({ kind: "event", day: today, time: "10:00" }, { reminder: noReminder }), at)?.data).toMatchObject({ reminder: noReminder });
    expect(saveEntryOf(card({ kind: "expense", amount: "1 200" }, { source: "private:olek" }), at)?.data).toMatchObject({ amount: "1200", source: "private", payerId: "olek" });
    expect(saveEntryOf(card({ kind: "pantry", quantity: 0.5 }), at)?.data).toMatchObject({ quantity: 0.5, expiresOn: null });
    expect(saveEntryOf(card({ kind: "shopping" }), at)).toBeNull();
    expect(shoppingItemOf(card({ kind: "shopping", text: "mleko", quantity: 1.5, unit: "l" }))).toEqual({ name: "mleko", quantity: 1.5, unit: "l" });
    expect(savedHref(card({ kind: "event", day: "2027-01-08" }), at)).toBe("/kalendarz?dom=dom&panel=2027-01-08");
  });
});

describe("the draft on the device", () => {
  const storage = () => {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key),
    };
  };
  it("comes back whole, and anything unreadable counts as empty", () => {
    const place = storage();
    const key = captureDraftKey("a", "dom");
    writeDraft(place, key, { text: "kup mleko", cards: [card()] });
    expect(parseDraft(place.getItem(key))).toEqual({ text: "kup mleko", cards: [card()] });
    writeDraft(place, key, emptyDraft);
    expect(place.length).toBe(0);
    for (const broken of [null, "{", "[]", '{"text":1,"cards":[]}', '{"text":"","cards":[{}]}']) expect(parseDraft(broken)).toBe(emptyDraft);
  });
  it("belongs to one account: signing out removes hers and leaves the other's", () => {
    const place = storage();
    writeDraft(place, captureDraftKey("a", "dom"), { text: "moje", cards: [] });
    writeDraft(place, captureDraftKey("ab"), { text: "nie moje", cards: [] });
    rememberSource(place, "a", "dom", "pool");
    expect(rememberedSource(place, "a", "dom")).toBe("pool");
    clearCaptureData(place, "a");
    expect(rememberedSource(place, "a", "dom")).toBe("");
    expect(parseDraft(place.getItem(captureDraftKey("ab"))).text).toBe("nie moje");
    expect(hasCaptureData(place)).toBe(true);
  });
});
