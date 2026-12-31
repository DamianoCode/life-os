import type { Page } from "@playwright/test";

const own = { zadanie: ".task-add > summary", wydatek: ".budget-tabbar-add", przepis: ".recipes-header > .recipe-add-button" };

/**
 * The one button on the screen that opens the module's form: "Dodaj" in the phone's bar, the screen's own on wide ones.
 * In the bar it answers only once the page is hydrated and the form has said that it is there.
 */
export const addButton = (page: Page, what: keyof typeof own) =>
  page.locator(`.shell-tab-add[aria-label^="Dodaj ${what}"], ${own[what]}`).filter({ visible: true });
