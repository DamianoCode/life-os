import { describe, expect, it } from "vitest";
import { chunkCookbookPages, splitCookbookChunk, type CookbookChunk } from "../../src/modules/kitchen/cookbook/chunks";
import {
  cookbookPageLabel, cookbookPreviewRows, cookbookSaveBody, defaultCookbookSelection, filterCookbookRows, randomRequestKey,
} from "../../src/modules/kitchen/cookbook/import-preview";
import {
  cancelCookbookQueue, chunkPagesLabel, cookbookChunkFingerprint, cookbookFragmentOutcome, cookbookProgress, createCookbookQueue,
  finishCookbookJob, matchedFragments, nextCookbookJobs, resumeCookbookQueue, savedCookbookQueue, startCookbookJob, withoutCookbookRecipes,
  type CookbookImportedRecipe, type CookbookQueue,
} from "../../src/modules/kitchen/cookbook/import-queue";
import {
  clearCookbookImport, cookbookImportStorageKey, loadCookbookImport, sameCookbookFile, storeCookbookImport, type CookbookSavedImport,
} from "../../src/modules/kitchen/cookbook/import-session";
import { handleCookbookSavePost, type CookbookSaveHttpDependencies } from "../../src/modules/kitchen/cookbook/save-http";
import {
  cookbookBookTitleError, cookbookNoRecipesError, cookbookTooManyRecipesError, parseCookbookSave,
} from "../../src/modules/kitchen/cookbook/save-input";
import { cookbookSaveMaxBytes, cookbookSaveMaxRecipes } from "../../src/modules/kitchen/cookbook/limits";

// Made-up text only: no real cookbook.
const page = (number: number, chars = 3000) => ({ page: number, text: `Strona ${number}. ${"Wymyślony tekst kuchenny. ".repeat(Math.ceil(chars / 26))}`.slice(0, chars) });
const book = (pages: number, chars = 3000) => Array.from({ length: pages }, (_, index) => page(index + 1, chars));

function recipe(title: string, pageNumber: number | null, patch: Partial<CookbookImportedRecipe> = {}): CookbookImportedRecipe {
  return {
    title, page: pageNumber, servings: 4, prepMinutes: 30, instructions: "Wymieszaj.\nUpiecz.",
    ingredients: [{ name: "mąki", quantity: 200, unit: "g", note: null, shoppingName: "mąka", line: "200 g mąki" }],
    incomplete: false, warnings: [], existing: null, source: pageNumber === null ? null : { page: pageNumber, printed: false },
    ...patch,
  };
}

const ok = (recipes: CookbookImportedRecipe[] = [], warnings: string[] = []) => ({ kind: "recipes" as const, recipes, warnings });

/** Runs the queue the way the screen does, answering each fragment with `answer`. */
function drain(queue: CookbookQueue, answer: (chunk: CookbookChunk, index: number) => Parameters<typeof finishCookbookJob>[2], max = 1000) {
  let state = queue;
  let calls = 0;
  for (let step = 0; step < max; step += 1) {
    const ids = nextCookbookJobs(state);
    if (ids.length === 0) break;
    for (const id of ids) state = startCookbookJob(state, id);
    for (const id of ids) {
      const job = state.jobs.find((item) => item.id === id)!;
      state = finishCookbookJob(state, id, answer(job.chunk, calls), 1_000);
      calls += 1;
    }
  }
  return { state, calls };
}

describe("cookbook import queue", () => {
  const chunks = chunkCookbookPages(book(30)); // 3000 characters a page: 4 new pages a fragment

  it("starts at most two fragments at once, in book order", () => {
    const queue = createCookbookQueue(chunks);
    expect(chunks.length).toBeGreaterThan(5);
    const first = nextCookbookJobs(queue);
    expect(first).toEqual(queue.jobs.slice(0, 2).map(({ id }) => id));
    const running = first.reduce(startCookbookJob, queue);
    expect(nextCookbookJobs(running)).toEqual([]);
    const oneDone = finishCookbookJob(running, first[0], ok(), 0);
    expect(nextCookbookJobs(oneDone)).toEqual([queue.jobs[2].id]);
  });

  it("gives the same fingerprint for the same text and another for another text", () => {
    const again = chunkCookbookPages(book(30));
    expect(again.map(cookbookChunkFingerprint)).toEqual(chunks.map(cookbookChunkFingerprint));
    expect(new Set(chunks.map(cookbookChunkFingerprint)).size).toBe(chunks.length);
    const changed = chunkCookbookPages(book(30).map((item) => (item.page === 2 ? { ...item, text: `${item.text.slice(0, -1)}X` } : item)));
    expect(cookbookChunkFingerprint(changed[0])).not.toBe(cookbookChunkFingerprint(chunks[0]));
    expect(cookbookChunkFingerprint(changed[2])).toBe(cookbookChunkFingerprint(chunks[2]));
  });

  it("merges each fragment's recipes without copies from the overlap", () => {
    const { state } = drain(createCookbookQueue(chunks), (_, index) =>
      ok(index === 0 ? [recipe("Zupa próbna", 4, { incomplete: true })] : index === 1 ? [recipe("Zupa próbna", 4), recipe("Placki", 6)] : []));
    expect(state.recipes.map(({ title, incomplete }) => [title, incomplete])).toEqual([["Zupa próbna", false], ["Placki", false]]);
    expect(cookbookProgress(state)).toMatchObject({ total: chunks.length, finished: chunks.length, current: chunks.length + 1, recipes: 2, complete: true });
  });

  it("splits a fragment the model could not take and reads both halves; a fragment that cannot be split is skipped with its pages", () => {
    const queue = createCookbookQueue(chunks);
    const [first] = nextCookbookJobs(queue);
    const split = finishCookbookJob(startCookbookJob(queue, first), first, { kind: "split" }, 0);
    const halves = splitCookbookChunk(chunks[0])!;
    expect(split.jobs.slice(0, 2).map(({ id }) => id)).toEqual(halves.map(cookbookChunkFingerprint));
    expect(split.jobs).toHaveLength(chunks.length + 1);
    expect(split.splits).toEqual([first]);

    const single = createCookbookQueue([{ pages: [{ page: 7, text: "Krótka strona z przepisem." }], cutPages: [] }]);
    const [only] = nextCookbookJobs(single);
    const skipped = finishCookbookJob(startCookbookJob(single, only), only, { kind: "split" }, 0);
    expect(skipped.jobs[0]).toMatchObject({ status: "skipped" });
    expect(skipped.jobs[0].error).toContain("s. 7 pliku");
    expect(cookbookProgress(skipped).complete).toBe(true);
  });

  it("waits after a busy 429 and goes on by itself, without counting a failure", () => {
    const queue = createCookbookQueue(chunks);
    const [first, second] = nextCookbookJobs(queue);
    let state = startCookbookJob(startCookbookJob(queue, first), second);
    state = finishCookbookJob(state, first, { kind: "limit", limit: "busy", retryAfterMs: 5_000, error: "Trwa już odczyt." }, 10_000);
    expect(state.pause).toEqual({ kind: "wait", until: 15_000, error: "Trwa już odczyt." });
    expect(state.jobs[0].status).toBe("pending");
    expect(nextCookbookJobs(state)).toEqual([]);
    // The other fragment still lands while waiting.
    state = finishCookbookJob(state, second, ok([recipe("Placki", 5)]), 11_000);
    expect(state.recipes).toHaveLength(1);
    state = resumeCookbookQueue(state);
    expect(nextCookbookJobs(state)[0]).toBe(first);
    expect(cookbookProgress(state).failed).toEqual([]);
  });

  it("stops at the daily limit, keeps the progress and resumes from the first unread fragment, also after a reload", () => {
    let calls = 0;
    const answer = (chunk: CookbookChunk) => {
      calls += 1;
      if (calls > 3) return { kind: "limit" as const, limit: "daily" as const, retryAfterMs: 3_600_000, error: "Wykorzystano limit odczytu książek." };
      return ok([recipe(`Przepis ze strony ${chunk.pages.at(-1)!.page}`, chunk.pages.at(-1)!.page)]);
    };
    const { state } = drain(createCookbookQueue(chunks), answer);
    expect(state.pause).toMatchObject({ kind: "daily", retryAfterMs: 3_600_000 });
    const progress = cookbookProgress(state);
    expect(progress).toMatchObject({ finished: 3, current: 4, recipes: 3, complete: false, failed: [] });

    // After a reload: the same text gives the same fragments, the three read ones are not sent again.
    const saved = JSON.parse(JSON.stringify(savedCookbookQueue(state)));
    expect(JSON.stringify(saved)).not.toContain("Wymyślony tekst kuchenny");
    const resumed = createCookbookQueue(chunkCookbookPages(book(30)), saved);
    expect(matchedFragments(resumed)).toBe(3);
    expect(cookbookProgress(resumed).current).toBe(4);
    const sent: string[] = [];
    const finished = drain(resumed, (chunk) => {
      sent.push(cookbookChunkFingerprint(chunk));
      return ok();
    }).state;
    expect(sent).toEqual(chunks.slice(3).map(cookbookChunkFingerprint));
    expect(finished.recipes).toHaveLength(3);
    expect(cookbookProgress(finished).complete).toBe(true);
  });

  it("splits again on resume a fragment split before, so its halves are recognised", () => {
    const queue = createCookbookQueue(chunks);
    const [first] = nextCookbookJobs(queue);
    let state = finishCookbookJob(startCookbookJob(queue, first), first, { kind: "split" }, 0);
    const [half] = nextCookbookJobs(state);
    state = finishCookbookJob(startCookbookJob(state, half), half, ok([recipe("Zupa", 1)]), 0);
    const resumed = createCookbookQueue(chunks, savedCookbookQueue(state));
    expect(resumed.jobs.map(({ status }) => status).slice(0, 3)).toEqual(["done", "pending", "pending"]);
    expect(resumed.jobs[1].id).toBe(state.jobs[1].id);
  });

  it("marks a failed fragment for a retry and goes on with the rest", () => {
    const { state } = drain(createCookbookQueue(chunks), (_, index) => (index === 1 ? { kind: "failed", error: "Odczyt trwał za długo." } : ok()));
    const progress = cookbookProgress(state);
    expect(progress.complete).toBe(true);
    expect(progress.failed.map(({ error }) => error)).toEqual(["Odczyt trwał za długo."]);
    // A failed fragment is not kept as read: a resume reads it again.
    expect(savedCookbookQueue(state).done).toHaveLength(chunks.length - 1);
    const retried = resumeCookbookQueue(state, { retryFailed: true });
    expect(nextCookbookJobs(retried)).toEqual([progress.failed[0].id]);
  });

  it("stops the whole import on a lost session, keeping the fragment to read", () => {
    const queue = createCookbookQueue(chunks);
    const [first] = nextCookbookJobs(queue);
    const state = finishCookbookJob(startCookbookJob(queue, first), first, { kind: "stop", error: "Sesja wygasła." }, 0);
    expect(state.pause).toEqual({ kind: "stopped", error: "Sesja wygasła." });
    expect(state.jobs[0].status).toBe("pending");
    expect(nextCookbookJobs(state)).toEqual([]);
  });

  it("keeps the daily limit on screen when the person stops to look at the preview", () => {
    const queue = createCookbookQueue(chunks);
    const [first] = nextCookbookJobs(queue);
    const limited = finishCookbookJob(startCookbookJob(queue, first), first, { kind: "limit", limit: "daily", retryAfterMs: 1, error: "Limit" }, 0);
    expect(cancelCookbookQueue(limited).pause).toEqual(limited.pause);
  });

  it("cancels without losing what was read; an aborted fragment stays to read", () => {
    const queue = createCookbookQueue(chunks);
    const [first, second] = nextCookbookJobs(queue);
    let state = cancelCookbookQueue(startCookbookJob(startCookbookJob(queue, first), second));
    state = finishCookbookJob(state, first, ok([recipe("Zupa", 2)]), 0);
    state = finishCookbookJob(state, second, { kind: "cancelled" }, 0);
    expect(nextCookbookJobs(state)).toEqual([]);
    expect(cookbookProgress(state)).toMatchObject({ finished: 1, current: 2, recipes: 1 });
  });

  it("reads the endpoint's answers", () => {
    const source = (pageNumber: number) => ({ page: pageNumber + 40, printed: true });
    expect(cookbookFragmentOutcome(200, { ok: true, recipes: [{ ...recipe("Zupa", 3), source: undefined }], warnings: ["Uwaga"] }, source))
      .toMatchObject({ kind: "recipes", recipes: [{ title: "Zupa", page: 3, source: { page: 43, printed: true } }], warnings: ["Uwaga"] });
    expect(cookbookFragmentOutcome(429, { ok: false, error: "Trwa", retryAfterMs: 5000, limit: "busy" }, source))
      .toEqual({ kind: "limit", limit: "busy", retryAfterMs: 5000, error: "Trwa" });
    expect(cookbookFragmentOutcome(429, { ok: false, error: "Limit", retryAfterMs: 7_200_000, limit: "daily" }, source))
      .toEqual({ kind: "limit", limit: "daily", retryAfterMs: 7_200_000, error: "Limit" });
    // A 429 from a proxy (no body): treated as the daily limit, which waits for the person.
    expect(cookbookFragmentOutcome(429, null, source)).toMatchObject({ kind: "limit", limit: "daily", retryAfterMs: 5000 });
    expect(cookbookFragmentOutcome(502, { ok: false, error: "Za długi", code: "input_too_long" }, source)).toEqual({ kind: "split" });
    expect(cookbookFragmentOutcome(502, { ok: false, error: "Za dużo", code: "output_too_long" }, source)).toEqual({ kind: "split" });
    expect(cookbookFragmentOutcome(502, { ok: false, error: "Odczyt trwał za długo.", code: "timeout" }, source)).toEqual({ kind: "failed", error: "Odczyt trwał za długo." });
    expect(cookbookFragmentOutcome(401, { ok: false, error: "Sesja wygasła." }, source)).toEqual({ kind: "stop", error: "Sesja wygasła." });
    expect(cookbookFragmentOutcome(404, { ok: false, error: "Wyłączony" }, source)).toEqual({ kind: "stop", error: "Wyłączony" });
    expect(cookbookFragmentOutcome(504, null, source)).toMatchObject({ kind: "failed" });
  });

  it("labels a fragment by its pages of the file, the overlap page included", () => {
    expect(chunkPagesLabel(chunks[0])).toBe(`s. 1–${chunks[0].pages.at(-1)!.page} pliku`);
    expect(chunkPagesLabel(chunks[1])).toBe(`s. ${chunks[1].pages[0].page}–${chunks[1].pages.at(-1)!.page} pliku`);
    expect(chunkPagesLabel({ pages: [{ page: 9, text: "x" }], cutPages: [] })).toBe("s. 9 pliku");
  });
});

describe("cookbook import kept in the tab", () => {
  function memoryStorage() {
    const items = new Map<string, string>();
    return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
  }
  const saved: CookbookSavedImport = {
    version: 1, file: { name: "ksiazka.pdf", size: 1234 }, range: { from: 10, to: null }, book: "Kuchnia próbna", total: 12, resumeAt: 4,
    requestKey: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", queue: { done: ["a"], skipped: [], splits: [], recipes: [recipe("Zupa", 3)], warnings: [] },
  };

  it("keeps and restores the progress per person and household", () => {
    const storage = memoryStorage();
    const key = cookbookImportStorageKey("osoba", "dom");
    expect(key).not.toBe(cookbookImportStorageKey("osoba", "inny-dom"));
    expect(storeCookbookImport(storage, key, saved)).toBe(true);
    expect(loadCookbookImport(storage, key)).toEqual(saved);
    clearCookbookImport(storage, key);
    expect(loadCookbookImport(storage, key)).toBeNull();
  });

  it("drops a damaged entry and reports a full storage instead of throwing", () => {
    const storage = memoryStorage();
    storage.setItem("k", "{\"version\":2}");
    expect(loadCookbookImport(storage, "k")).toBeNull();
    expect(storage.items.has("k")).toBe(false);
    storage.setItem("k", "nie json");
    expect(loadCookbookImport(storage, "k")).toBeNull();
    const full = { ...memoryStorage(), setItem: () => { throw new DOMException("full", "QuotaExceededError"); } };
    expect(storeCookbookImport(full, "k", saved)).toBe(false);
    expect(storeCookbookImport(null, "k", saved)).toBe(false);
  });

  it("knows the same file by name and size, whatever its modification time", () => {
    expect(sameCookbookFile({ name: "a.pdf", size: 10 }, { name: "a.pdf", size: 10 })).toBe(true);
    expect(sameCookbookFile({ name: "a.pdf", size: 10 }, { name: "a.pdf", size: 11 })).toBe(false);
  });
});

describe("cookbook import preview", () => {
  const recipes = [
    recipe("Zupa z rzepy próbnej", 3, { source: { page: 45, printed: true } }),
    recipe("Placki testowe", 4, { existing: { recipeId: "r1", title: "placki testowe" } }),
    recipe("Sos kontrolny", null),
    recipe("Sos kontrolny", null, { instructions: "Inny sos." }),
  ];

  it("labels pages as printed or as pages of the file", () => {
    expect(cookbookPageLabel({ page: 45, printed: true })).toBe("s. 45");
    expect(cookbookPageLabel({ page: 7, printed: false })).toBe("s. 7 pliku");
    expect(cookbookPageLabel(null)).toBeNull();
    expect(cookbookPreviewRows(recipes).map(({ pageLabel }) => pageLabel)).toEqual(["s. 45", "s. 4 pliku", null, null]);
  });

  it("gives every row its own key and chooses only the new recipes", () => {
    const rows = cookbookPreviewRows(recipes);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(4);
    expect([...defaultCookbookSelection(rows)]).toEqual([rows[0].key, rows[2].key, rows[3].key]);
  });

  it("filters by title without case and Polish letters, using edited titles", () => {
    const rows = cookbookPreviewRows(recipes);
    expect(filterCookbookRows(rows, "RZEPY PROBNEJ").map(({ recipe: item }) => item.title)).toEqual(["Zupa z rzepy próbnej"]);
    expect(filterCookbookRows(rows, "  ")).toHaveLength(4);
    expect(filterCookbookRows(rows, "gulasz", new Map([[rows[1].key, "Gulasz testowy"]]))).toEqual([rows[1]]);
  });

  it("sends the chosen recipes with edited titles and the page as saved", () => {
    const rows = cookbookPreviewRows(recipes);
    const body = cookbookSaveBody({
      rows, selected: new Set([rows[0].key, rows[2].key]), titles: new Map([[rows[0].key, "Zupa z rzepy"]]),
      book: "Kuchnia próbna", householdId: "dom", requestKey: "k",
    });
    expect(body).toEqual({
      householdId: "dom", requestKey: "k", book: "Kuchnia próbna",
      recipes: [
        { title: "Zupa z rzepy", servings: 4, prepMinutes: 30, instructions: "Wymieszaj.\nUpiecz.", sourcePage: 45,
          ingredients: [{ name: "mąki", quantity: 200, unit: "g", note: null, shoppingName: "mąka" }] },
        { title: "Sos kontrolny", servings: 4, prepMinutes: 30, instructions: "Wymieszaj.\nUpiecz.", sourcePage: null,
          ingredients: [{ name: "mąki", quantity: 200, unit: "g", note: null, shoppingName: "mąka" }] },
      ],
    });
    expect(parseCookbookSave(body).ok).toBe(false); // "k" is not a request key
    expect(parseCookbookSave({ ...body, requestKey: randomRequestKey(), householdId: "dom" }).ok).toBe(true);
  });

  it("drops only the saved rows from an unfinished import", () => {
    const rows = cookbookPreviewRows(recipes);
    const left = withoutCookbookRecipes(recipes, new Set([rows[0].key, rows[3].key]));
    expect(left).toEqual([recipes[1], recipes[2]]);
    expect(withoutCookbookRecipes(recipes, new Set())).toEqual(recipes);
  });

  it("makes version-4 request keys without crypto.randomUUID", () => {
    expect(randomRequestKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(randomRequestKey((bytes) => bytes.fill(255))).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });
});

describe("cookbook save, checked again on the server", () => {
  const key = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
  const goodRecipe = {
    title: "Zupa z rzepy próbnej", servings: 4, prepMinutes: 40, instructions: "Gotuj.", sourcePage: 3,
    ingredients: [{ name: "masła", quantity: 100, unit: "g", note: null, shoppingName: "masło" }],
  };
  const body = (patch: Record<string, unknown> = {}) => ({ householdId: "dom-1", requestKey: key, book: "Kuchnia próbna", recipes: [goodRecipe], ...patch });

  it("builds the recipe as saved: book, page, aliases, nothing usually at home", () => {
    const parsed = parseCookbookSave(body());
    expect(parsed).toEqual({
      ok: true,
      input: {
        householdId: "dom-1", requestKey: key, book: "Kuchnia próbna",
        recipes: [{
          title: "Zupa z rzepy próbnej", servings: 4, prepMinutes: 40, instructions: "Gotuj.", sourceUrl: null, sourceBook: "Kuchnia próbna",
          sourcePage: 3, ingredients: [{ name: "masła", quantity: 100, unit: "g", note: null, shoppingName: "masło", usuallyAtHome: false }],
        }],
      },
    });
  });

  it("cleans text like the preview: control characters, NUL, lone surrogates, spaces", () => {
    const parsed = parseCookbookSave(body({
      book: "  Kuchnia\u0000  próbna\n ",
      recipes: [{ ...goodRecipe, title: "Zupa\u0007  z\nrzepy\uD800", instructions: "Krok 1\u0000\n\n\n\nKrok 2", ingredients: [{ ...goodRecipe.ingredients[0], name: " masła​ ", note: "  ", shoppingName: "masło\u0001" }] }],
    }));
    expect(parsed.ok && parsed.input).toMatchObject({
      book: "Kuchnia próbna",
      recipes: [{ title: "Zupa z rzepy", instructions: "Krok 1\n\nKrok 2", ingredients: [{ name: "masła", note: null, shoppingName: "masło" }] }],
    });
  });

  it("lists every recipe that does not pass, with its number and title", () => {
    const parsed = parseCookbookSave(body({
      recipes: [goodRecipe, { ...goodRecipe, title: "x".repeat(121) }, { ...goodRecipe, title: "Placki", servings: 0 }, { ...goodRecipe, sourcePage: 10_001 }, { ...goodRecipe, title: "  " }, { title: "Bez reszty" }],
    }));
    expect(parsed).toEqual({
      ok: false,
      errors: [
        `Przepis 2 („${"x".repeat(120)}”): nazwa musi mieć od 1 do 120 znaków.`,
        "Przepis 3 („Placki”): liczba porcji musi być od 1 do 50.",
        "Przepis 4 („Zupa z rzepy próbnej”): strona musi być od 1 do 10 000.",
        "Przepis 5: nazwa musi mieć od 1 do 120 znaków.",
        "Przepis 6: Nieprawidłowy zapis importu. Odśwież stronę i spróbuj ponownie.",
      ],
    });
  });

  it.each([
    ["no recipes", { recipes: [] }, cookbookNoRecipesError],
    ["too many recipes", { recipes: Array.from({ length: cookbookSaveMaxRecipes + 1 }, () => goodRecipe) }, cookbookTooManyRecipesError],
    ["an empty book title", { book: " \u0000 " }, cookbookBookTitleError],
    ["a too long book title", { book: "K".repeat(201) }, cookbookBookTitleError],
    ["a bad request key", { requestKey: "klucz" }, "Nieprawidłowy zapis importu. Odśwież stronę i spróbuj ponownie."],
    ["an extra field", { extra: true }, "Nieprawidłowy zapis importu. Odśwież stronę i spróbuj ponownie."],
  ])("refuses %s", (_, patch, error) => {
    expect(parseCookbookSave(body(patch))).toEqual({ ok: false, errors: [error] });
  });

  it("refuses an extra field in a recipe or an ingredient (strict, like the editor)", () => {
    expect(parseCookbookSave(body({ recipes: [{ ...goodRecipe, sourceUrl: "https://example.test" }] })).ok).toBe(false);
    expect(parseCookbookSave(body({ recipes: [{ ...goodRecipe, ingredients: [{ ...goodRecipe.ingredients[0], usuallyAtHome: true }] }] })).ok).toBe(false);
  });

  describe("POST /przepisy/import/zapis", () => {
    const origin = "http://localhost:3000";
    function post(data: unknown, headers: Record<string, string> = {}) {
      const text = typeof data === "string" ? data : JSON.stringify(data);
      return new Request(`${origin}/przepisy/import/zapis`, {
        method: "POST", body: text,
        headers: { origin, host: "localhost:3000", "sec-fetch-site": "same-origin", "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).length), ...headers },
      });
    }
    function dependencies(overrides: Partial<CookbookSaveHttpDependencies> = {}) {
      const calls: unknown[] = [];
      const deps: CookbookSaveHttpDependencies = {
        userId: async () => "osoba",
        save: async (userId, input) => {
          calls.push([userId, input]);
          return { replayed: false, created: input.recipes.length, book: input.book };
        },
        ...overrides,
      };
      return { deps, calls };
    }

    it("saves and answers without caching", async () => {
      const { deps, calls } = dependencies();
      const response = await handleCookbookSavePost(post(body()), deps);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: true, replayed: false, created: 1, book: "Kuchnia próbna" });
      expect(calls).toHaveLength(1);
    });

    it("checks the origin, the session and the size before reading the body", async () => {
      const { deps, calls } = dependencies();
      expect((await handleCookbookSavePost(post(body(), { origin: "https://zly.example" }), deps)).status).toBe(403);
      expect((await handleCookbookSavePost(post(body(), { "sec-fetch-site": "cross-site" }), deps)).status).toBe(403);
      expect((await handleCookbookSavePost(post(body()), { ...deps, userId: async () => null })).status).toBe(401);
      const large = await handleCookbookSavePost(post(body(), { "content-length": String(cookbookSaveMaxBytes + 1) }), deps);
      expect(large.status).toBe(413);
      expect((await large.json()).error).toContain("za duże");
      const request = post(body());
      request.headers.delete("content-length");
      expect((await handleCookbookSavePost(request, deps)).status).toBe(413);
      expect((await handleCookbookSavePost(post("{nie json"), deps)).status).toBe(400);
      expect(calls).toHaveLength(0);
    });

    it("returns every recipe problem and saves nothing", async () => {
      const { deps, calls } = dependencies();
      const response = await handleCookbookSavePost(post(body({ recipes: [goodRecipe, { ...goodRecipe, servings: 99 }] })), deps);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        ok: false, error: "Popraw przepisy i zapisz ponownie:", errors: ["Przepis 2 („Zupa z rzepy próbnej”): liczba porcji musi być od 1 do 50."],
      });
      expect((await (await handleCookbookSavePost(post(body({ book: "" })), deps)).json())).toEqual({ ok: false, error: cookbookBookTitleError });
      expect(calls).toHaveLength(0);
    });

    it("refuses a household the person is not in", async () => {
      const { deps } = dependencies({ save: async () => null });
      const response = await handleCookbookSavePost(post(body()), deps);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ ok: false, error: "To gospodarstwo jest już niedostępne." });
    });
  });
});
