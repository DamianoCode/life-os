import { describe, expect, it } from "vitest";
import { defaultWidgetIds, pulpitWidgetCatalog, pulpitWidgetIds, resolveWidgets } from "../../src/app/_pulpit/widget-catalog";

describe("pulpit widget catalog", () => {
  it("lists every id once, with metadata", () => {
    expect(pulpitWidgetCatalog.map(({ id }) => id).sort()).toEqual([...pulpitWidgetIds].sort());
    expect(new Set(pulpitWidgetCatalog.map(({ order }) => order)).size).toBe(pulpitWidgetCatalog.length);
  });

  it("turns on month, pool, categories near limit and goals by default", () => {
    expect(defaultWidgetIds).toEqual(["month", "pool", "categories-near-limit", "goals"]);
  });

  it("offers the shopping list as an opt-in household widget", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "shopping-list")).toMatchObject({
      label: "Lista zakupów", requiresHousehold: true, defaultOn: false,
    });
  });

  it("offers the expiring pantry products as an opt-in household widget, after the shopping list", () => {
    expect(pulpitWidgetCatalog.find(({ id }) => id === "pantry-expiring")).toMatchObject({
      label: "Zapasy: termin się kończy", requiresHousehold: true, defaultOn: false,
    });
    expect([...pulpitWidgetCatalog].sort((a, b) => a.order - b.order).map(({ id }) => id)).toEqual([
      "month", "pool", "categories-near-limit", "goals", "shopping-list", "pantry-expiring", "meal-plan-today", "calendar-week", "upcoming-tasks", "trend", "plan-balance",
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

describe("resolveWidgets", () => {
  it.each([undefined, null, "month", 42, { month: true }])("falls back to defaults for %j", (saved) => {
    expect(resolveWidgets(saved)).toEqual(defaultWidgetIds);
  });

  it("keeps the saved order", () => {
    expect(resolveWidgets(["trend", "month", "upcoming-tasks"])).toEqual(["trend", "month", "upcoming-tasks"]);
    expect(resolveWidgets(["shopping-list", "month"])).toEqual(["shopping-list", "month"]);
  });

  it("does not add new widgets to a layout saved before them", () => {
    expect(resolveWidgets(["month", "pool", "categories-near-limit", "goals"])).toEqual(["month", "pool", "categories-near-limit", "goals"]);
  });

  it("drops unknown ids, non-strings and duplicates", () => {
    expect(resolveWidgets(["pool", "weather", 3, "pool", null, "goals", "goals"])).toEqual(["pool", "goals"]);
  });

  it("falls back to defaults when nothing in the list is known", () => {
    expect(resolveWidgets(["weather", "news"])).toEqual(defaultWidgetIds);
  });

  it("respects a deliberately empty list", () => {
    expect(resolveWidgets([])).toEqual([]);
  });

  it("returns a fresh array the caller may change", () => {
    const ids = resolveWidgets(undefined);
    ids.pop();
    expect(defaultWidgetIds).toHaveLength(4);
  });
});
