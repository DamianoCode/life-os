import { describe, expect, it } from "vitest";
import { secondColumnStart } from "../../src/app/_shopping/two-columns";

describe("podział listy na dwie kolumny", () => {
  it("nie dzieli pustej listy ani jednego działu", () => {
    expect(secondColumnStart([])).toBeNull();
    expect(secondColumnStart([12])).toBeNull();
  });

  it("wyrównuje wysokość kolumn, licząc też nagłówki", () => {
    expect(secondColumnStart([2, 1, 4, 2, 2, 1, 3, 2, 1])).toBe(4);
    expect(secondColumnStart([1, 1, 1, 5])).toBe(3);
  });

  it("długi dział zostaje w całości w swojej kolumnie", () => {
    expect(secondColumnStart([20, 1, 1])).toBe(1);
    expect(secondColumnStart([1, 1, 20])).toBe(2);
  });

  it("przy równych podziałach pierwsza kolumna dostaje więcej", () => {
    expect(secondColumnStart([1, 1, 1])).toBe(2);
  });
});
