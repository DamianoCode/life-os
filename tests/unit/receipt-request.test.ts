import { beforeEach, describe, expect, it, vi } from "vitest";
import { receiptMaxBytes } from "../../src/modules/budget/receipt/limits";
import { createRateLimiter } from "../../src/modules/budget/receipt/rate-limit";
import { readReceiptForForm, type ReceiptRequestDependencies } from "../../src/modules/budget/receipt/request";
import { readReceiptDraft } from "../../src/modules/budget/receipt/service";
import { createFakeExtractor } from "../fixtures/fake-extractor";
import { syntheticPdf, syntheticPng, syntheticReceiptAnswer } from "../fixtures/receipt";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  asUser: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("../../src/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("../../src/db/database", () => ({ asUser: mocks.asUser }));

const { readReceiptAction } = await import("../../src/modules/budget/receipt-action");

function form(file: File | string | null, householdId = "dom-1") {
  const data = new FormData();
  data.set("householdId", householdId);
  if (file !== null) data.set("file", file);
  return data;
}

const png = () => new File([syntheticPng], "paragon.png", { type: "image/png" });
const now = new Date("2026-03-20T12:00:00Z");

function dependencies(overrides: Partial<ReceiptRequestDependencies> = {}) {
  const extractor = createFakeExtractor(syntheticReceiptAnswer);
  const deps = {
    enabled: vi.fn(() => true),
    isMember: vi.fn(async () => true),
    limiter: createRateLimiter([{ max: 10, windowMs: 600_000 }]),
    read: vi.fn((context, file) => readReceiptDraft(context, file, { extractor, now })),
    ...overrides,
  } satisfies ReceiptRequestDependencies;
  return { deps, extractor };
}

describe("reading a receipt for the expense form", () => {
  it("returns form values and warnings only", async () => {
    const { deps, extractor } = dependencies();
    const response = await readReceiptForForm("ala", form(png()), deps);
    expect(response).toEqual({
      ok: true,
      values: { amount: "123,45", title: "Sklep Testowy Sp. z o.o.", category: "food", expenseDate: "2026-03-14" },
      warnings: [],
    });
    expect(extractor.calls).toBe(1);
    expect(deps.isMember).toHaveBeenCalledWith("ala", "dom-1");
    expect(deps.read).toHaveBeenCalledWith({ userId: "ala", householdId: "dom-1" }, { bytes: syntheticPng, mediaType: "image/png" });
  });

  it("does not call the provider when the feature is off", async () => {
    const { deps, extractor } = dependencies({ enabled: () => false });
    expect(await readReceiptForForm("ala", form(png()), deps)).toEqual({ ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." });
    expect(deps.isMember).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("refuses a household without active membership before reading the file", async () => {
    const { deps, extractor } = dependencies({ isMember: vi.fn(async () => false) });
    const file = png();
    const arrayBuffer = vi.spyOn(file, "arrayBuffer");
    expect(await readReceiptForForm("ala", form(file), deps)).toEqual({ ok: false, error: "To gospodarstwo jest już niedostępne." });
    expect(await readReceiptForForm("ala", form(png(), ""), deps)).toEqual({ ok: false, error: "To gospodarstwo jest już niedostępne." });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("checks the size before reading the bytes", async () => {
    const { deps, extractor } = dependencies();
    const large = new File([new Uint8Array(receiptMaxBytes + 1)], "duzy.png", { type: "image/png" });
    const arrayBuffer = vi.spyOn(large, "arrayBuffer");
    expect(await readReceiptForForm("ala", form(large), deps)).toEqual({ ok: false, error: "Plik jest za duży. Maksymalny rozmiar to 5 MB." });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(await readReceiptForForm("ala", form(new File([], "pusty.png", { type: "image/png" })), deps))
      .toEqual({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." });
    expect(await readReceiptForForm("ala", form("tekst"), deps)).toEqual({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." });
    expect(await readReceiptForForm("ala", form(null), deps)).toEqual({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." });
    expect(extractor.calls).toBe(0);
  });

  it("rejects a file whose bytes do not match its type without using the limit", async () => {
    const limiter = { take: vi.fn(() => ({ allowed: true as const })) };
    const { deps, extractor } = dependencies({ limiter });
    const fake = new File([syntheticPdf], "paragon.png", { type: "image/png" });
    expect(await readReceiptForForm("ala", form(fake), deps)).toEqual({ ok: false, error: "Wybierz zdjęcie JPG, PNG lub WebP albo plik PDF." });
    expect(limiter.take).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("stops at the per-person limit before the paid request", async () => {
    const { deps, extractor } = dependencies({ limiter: createRateLimiter([{ max: 2, windowMs: 600_000 }]) });
    expect((await readReceiptForForm("ala", form(png()), deps)).ok).toBe(true);
    expect((await readReceiptForForm("ala", form(png()), deps)).ok).toBe(true);
    const refused = await readReceiptForForm("ala", form(png()), deps);
    expect(refused).toEqual({ ok: false, error: "Wykorzystano limit odczytów paragonów. Spróbuj ponownie za 10 min albo wpisz dane ręcznie." });
    expect(extractor.calls).toBe(2);
    expect((await readReceiptForForm("ola", form(png()), deps)).ok).toBe(true);
  });

  it("passes on only the Polish message when the provider fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing = { provider: "fake", model: "fake", extract: async () => { throw new Error("HTTP 500 secret body"); } };
    const { deps } = dependencies({ read: (context, file) => readReceiptDraft(context, file, { extractor: failing }) });
    expect(await readReceiptForForm("ala", form(png()), deps)).toEqual({ ok: false, error: "Nie udało się odczytać paragonu. Wpisz dane ręcznie." });
    warn.mockRestore();
  });
});

describe("readReceiptAction", () => {
  beforeEach(() => {
    mocks.getSession.mockReset();
    mocks.asUser.mockReset();
  });

  it("sends a visitor without a session to sign in", async () => {
    mocks.getSession.mockResolvedValue(null);
    await expect(readReceiptAction(form(png()))).rejects.toThrow("redirect:/logowanie");
    expect(mocks.asUser).not.toHaveBeenCalled();
  });

  it("checks membership as the signed-in person", async () => {
    vi.stubEnv("RECEIPT_PROVIDER", "openai-compatible");
    vi.stubEnv("RECEIPT_MODEL", "test");
    vi.stubEnv("RECEIPT_BASE_URL", "http://127.0.0.1:9/v1");
    mocks.getSession.mockResolvedValue({ user: { id: "ala" } });
    mocks.asUser.mockResolvedValue(false);
    expect(await readReceiptAction(form(png()))).toEqual({ ok: false, error: "To gospodarstwo jest już niedostępne." });
    expect(mocks.asUser).toHaveBeenCalledWith("ala", expect.any(Function), { accessMode: "read only" });
    vi.unstubAllEnvs();
  });

  it("is off without receipt configuration", async () => {
    vi.stubEnv("RECEIPT_PROVIDER", "");
    mocks.getSession.mockResolvedValue({ user: { id: "ala" } });
    expect(await readReceiptAction(form(png()))).toEqual({ ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." });
    expect(mocks.asUser).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
