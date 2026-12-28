import { expect, it } from "vitest";
import { completedShown } from "../../src/modules/tasks/completed-page";

it("rounds `?ukonczone=` up to whole pages and falls back to one page", () => {
  expect([undefined, "", "0", "-5", "abc", "1e9", "12", "30"].map(completedShown)).toEqual(Array(8).fill(30));
  expect(completedShown("31")).toBe(60);
  expect(completedShown("90")).toBe(90);
  expect(completedShown("999999999")).toBe(30_000);
  expect(completedShown("9999999999999")).toBe(30);
});
