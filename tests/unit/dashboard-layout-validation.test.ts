import { describe, expect, it } from "vitest";
import { pulpitWidgetIds } from "../../src/app/_pulpit/widget-catalog";
import { dashboardLayoutSchema } from "../../src/modules/pulpit/validation";

describe("dashboard layout validation", () => {
  it("accepts known ids in the requested order, including the full catalog", () => {
    const widgetIds = [...pulpitWidgetIds].reverse();
    expect(dashboardLayoutSchema.parse(widgetIds)).toEqual(widgetIds);
  });

  it("accepts an empty selection", () => {
    expect(dashboardLayoutSchema.parse([])).toEqual([]);
  });

  it("rejects unknown ids, duplicates and non-string values", () => {
    for (const invalid of [["removed-widget"], ["trend", "trend"], ["month", 1], "month", null]) {
      expect(dashboardLayoutSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("rejects a layout longer than the widget catalog", () => {
    const result = dashboardLayoutSchema.safeParse([...pulpitWidgetIds, pulpitWidgetIds[0]]);
    expect(result.error?.issues).toContainEqual(expect.objectContaining({ code: "too_big", maximum: pulpitWidgetIds.length }));
  });
});
