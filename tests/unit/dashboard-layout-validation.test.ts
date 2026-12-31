import { describe, expect, it } from "vitest";
import { pulpitCardIds, pulpitWidgetIds } from "../../src/app/_pulpit/widget-catalog";
import { automaticLayout, defaultLayout } from "../../src/modules/pulpit/cards";
import { chosenCardsSchema, dashboardLayoutSchema } from "../../src/modules/pulpit/validation";

const layout = defaultLayout();
const [today, month] = layout;
const accepts = (value: unknown) => dashboardLayoutSchema.safeParse(value).success;

describe("dashboard layout validation", () => {
  it("accepts the default layout, all cards and \"Na dziś\" alone", () => {
    for (const valid of [layout, automaticLayout(pulpitCardIds), automaticLayout(["today"])]) {
      expect(dashboardLayoutSchema.parse(valid)).toEqual(valid);
    }
  });

  it.each<[string, unknown]>([
    ["not a list", { today }],
    ["the old list of names", ["month"]],
    ["an unknown card", [today, { ...month, id: "weather" }]],
    ["the same card twice", [...layout, { ...month, y: 100 }]],
    ["no \"Na dziś\"", layout.slice(1)],
    ["an unknown field", [{ ...today, note: "x" }]],
    ["cards on the same cells", [today, { ...month, x: today.x, y: today.y }]],
    ["a card outside the grid", [{ ...today, x: 12 - today.w + 1 }]],
    ["a negative place", [{ ...today, y: -1 }]],
    ["a place out of reach", [{ ...today, y: 1e9 }]],
    ["part of a cell", [{ ...today, h: 5.5 }]],
    ["a size the card does not have", [{ ...today, h: 1 }]],
    ["text instead of a number", [{ ...today, x: "0" }]],
  ])("rejects %s", (_, invalid) => expect(accepts(invalid)).toBe(false));
});

describe("cards chosen without JavaScript", () => {
  it("accepts known names once each, also none", () => {
    for (const valid of [[], ["trend"], [...pulpitWidgetIds]]) expect(chosenCardsSchema.parse(valid)).toEqual(valid);
    for (const invalid of [["weather"], ["trend", "trend"], ["today"], [1], "trend"]) expect(chosenCardsSchema.safeParse(invalid).success).toBe(false);
  });
});
