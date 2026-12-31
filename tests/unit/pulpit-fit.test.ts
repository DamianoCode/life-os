import { describe, expect, it } from "vitest";
import { fitCount, innerSize, rowHeightIn } from "../../src/modules/pulpit/fit";

describe("rows that fit in a card", () => {
  const rows = (count: number) => Array.from({ length: count }, () => 3);

  it("shows all when all fit, without room for \"i jeszcze N\"", () => {
    expect(fitCount(rows(4), 12)).toBe(4);
  });

  it("leaves room for the line about the rest", () => {
    expect(fitCount(rows(4), 11.9)).toBe(3);
    expect(fitCount(rows(5), 12)).toBe(3);
    // Four came, more exist: the line is needed even though these four would fit.
    expect(fitCount(rows(4), 12, 9)).toBe(3);
  });

  it("always shows something, and nothing for an empty list", () => {
    expect(fitCount(rows(4), 1)).toBe(1);
    expect(fitCount([], 10)).toBe(0);
  });

  it("counts lines of long texts by the width of the card", () => {
    const row = { rem: 3, wraps: [{ chars: 60, font: 1, beside: 4 }] };
    expect(rowHeightIn(40, row)).toBe(3);
    expect(rowHeightIn(22, row)).toBe(4.5);
  });

  it("knows the inside of a card on both screens", () => {
    expect(innerSize("wide", { w: 12, h: 4 })).toEqual({ width: 54 - 2.45, height: 11 - 2.13 });
    expect(innerSize("tablet", { w: 1, h: 4 }).width).toBeCloseTo(19.5 - 2.45);
  });
});
