/**
 * Limits of "Przepis z linku" in one place. No dependencies: safe for client bundles.
 * The cut lengths are the database's (`recipes`, `recipe_ingredients` checks), as in the cookbook import.
 */
export const linkTitleMaxLength = 120;
export const linkIngredientNameMaxLength = 120;
export const linkNoteMaxLength = 200;
export const linkInstructionsMaxLength = 20_000;
export const linkMaxIngredients = 60;
/** Servings when the page gives none; the recipe form's default. */
export const linkDefaultServings = 4;
/** JSON-LD blocks read from one page; real pages have a handful. */
export const linkMaxJsonLdBlocks = 50;

/** The whole JSON body `{ householdId, url }`: a 2000-character link fits with room to spare. */
export const linkMaxRequestBytes = 4 * 1024;
/** Longest link accepted, the same as `recipes.source_url`. */
export const linkUrlMaxLength = 2000;

/**
 * Links per person and day. Every attempt counts, also a failed one: each one makes the server open an
 * address. Separate from the cookbook and receipt counters (those are paid AI reads).
 */
export const linkRateLimits = [{ max: 30, windowMs: 24 * 60 * 60 * 1000 }] as const;
/** Reads running at once per person (another tab, a double click) and in the whole process. */
export const linkConcurrentPerUser = 2;
export const linkConcurrentInstance = 8;
/** How long the screen should wait before trying again when reads are busy. */
export const linkBusyRetryMs = 5_000;
