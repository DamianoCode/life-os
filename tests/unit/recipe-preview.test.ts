import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { isRecipePanelFolded, recipePanelCookie, recipePanelCookieLine } from "../../src/app/_meal-plan/recipe-panel";
import { handleRecipePreviewGet, type PreviewDeps } from "../../src/modules/kitchen/preview";

const id = randomUUID();
const request = new Request(`http://localhost/przepisy/${id}/podglad`);
const ingredient = { id: randomUUID(), quantity: 200, unit: "g", name: "mąki", shoppingName: "mąka", note: null, usuallyAtHome: false };
const recipe = {
  id, householdId: randomUUID(), createdByUserId: "autor", title: "Placki", servings: 4, prepMinutes: 20, instructions: "Usmaż.",
  ingredients: [{ ...ingredient, recipeId: id, position: 0 }],
};
const deps = (read: PreviewDeps["read"], user: string | null = "iga") => ({ userId: async () => user, read });

describe("recipe preview", () => {
  it("answers with what the drawer shows and nothing else, never cached", async () => {
    const pantry = { stock: [{ name: "mąka", quantity: 1, unit: "kg" as const, packageQuantity: null, packageUnit: null }], href: "/zapasy?dom=dom" };
    const read = vi.fn(async () => ({ recipe: recipe as never, pantry }));
    const response = await handleRecipePreviewGet(request, { id }, deps(read));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ servings: 4, prepMinutes: 20, instructions: "Usmaż.", ingredients: [ingredient], pantry });
    expect(read).toHaveBeenCalledWith("iga", id);
  });

  it("leaves the pantry out when nobody keeps one", async () => {
    const response = await handleRecipePreviewGet(request, { id }, deps(async () => ({ recipe: recipe as never, pantry: undefined })));
    expect(await response.json()).not.toHaveProperty("pantry");
  });

  it("does not read for somebody signed out or a malformed id", async () => {
    const read = vi.fn();
    expect((await handleRecipePreviewGet(request, { id }, deps(read, null))).status).toBe(401);
    expect((await handleRecipePreviewGet(request, { id: "nowy" }, deps(read))).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it("says 404 without access and lets other errors through", async () => {
    expect((await handleRecipePreviewGet(request, { id }, deps(async () => null))).status).toBe(404);
    await expect(handleRecipePreviewGet(request, { id }, deps(async () => { throw new Error("baza"); }))).rejects.toThrow("baza");
  });
});

describe("the folded recipe panel", () => {
  it("is remembered in a cookie of the meal plan and forgotten when unfolded", () => {
    const line = recipePanelCookieLine(true, true);
    expect(line).toMatch(new RegExp(`^${recipePanelCookie}=\\w+; path=/jadlospis; max-age=34560000; samesite=lax; secure$`));
    expect(isRecipePanelFolded(/=(\w+)/.exec(line)![1])).toBe(true);
    expect(recipePanelCookieLine(false, false)).toBe(`${recipePanelCookie}=; path=/jadlospis; max-age=0; samesite=lax`);
    expect([isRecipePanelFolded(undefined), isRecipePanelFolded("")]).toEqual([false, false]);
  });
});
