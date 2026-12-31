import { describe, expect, it } from "vitest";
import { defaultWidgetIds, pulpitWidgetCatalog, pulpitWidgetIds } from "../../src/app/_pulpit/widget-catalog";

describe("pulpit widget catalog", () => {
  it("lists every id once, with metadata", () => {
    expect(pulpitWidgetCatalog.map(({ id }) => id).sort()).toEqual([...pulpitWidgetIds].sort());
    expect(new Set(pulpitWidgetCatalog.map(({ order }) => order)).size).toBe(pulpitWidgetCatalog.length);
  });

  it("turns on the budget summary, recurring bills and shopping list by default", () => {
    expect(defaultWidgetIds).toEqual(["month", "bills", "shopping-list"]);
  });

  it("includes the shopping list in the household defaults", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "shopping-list")).toMatchObject({
      label: "Lista zakupów", requiresHousehold: true, defaultOn: true,
    });
  });

  it("offers the expiring pantry products as an opt-in household widget, after the shopping list", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "pantry-expiring")).toMatchObject({
      label: "Zapasy: termin się kończy", requiresHousehold: true, defaultOn: false,
    });
    expect([...pulpitWidgetCatalog].sort((a, b) => a.order - b.order).map(({ id }) => id)).toEqual([
      "month", "bills", "pool", "categories-near-limit", "goals", "shopping-list", "pantry-expiring", "meal-plan-today", "calendar-week", "upcoming-tasks", "trend", "plan-balance",
    ]);
  });

  it("offers today's meal plan as an opt-in household widget, so saved layouts stay as they were", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "meal-plan-today")).toMatchObject({
      label: "Dziś w jadłospisie", requiresHousehold: true, defaultOn: false,
    });
    expect(defaultWidgetIds).not.toContain("meal-plan-today");
  });

  it("offers the next seven days of the calendar as an opt-in widget that works without a household", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "calendar-week")).toMatchObject({
      label: "Najbliższe 7 dni", requiresHousehold: false, defaultOn: false,
    });
    expect(defaultWidgetIds).not.toContain("calendar-week");
  });

  it("only the task and calendar widgets work without a household", () => {
    expect(pulpitWidgetCatalog.filter(({ requiresHousehold }) => !requiresHousehold).map(({ id }) => id))
      .toEqual(["calendar-week", "upcoming-tasks"]);
  });
});
