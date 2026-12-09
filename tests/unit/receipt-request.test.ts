import { describe, expect, it, vi } from "vitest";
import { sameOrigin } from "../../src/lib/same-origin";
import { handleReceiptPost, type ReceiptHttpDependencies } from "../../src/modules/budget/receipt/http";
import { receiptMaxBytes, receiptMaxRequestBytes } from "../../src/modules/budget/receipt/limits";
import { createReceiptLimits } from "../../src/modules/budget/receipt/rate-limit";
import { readReceiptForForm, type ReceiptRequestDependencies } from "../../src/modules/budget/receipt/request";
import { readReceiptDraft } from "../../src/modules/budget/receipt/service";
import { createFakeExtractor } from "../fixtures/fake-extractor";
import { syntheticJpeg, syntheticPdf, syntheticPng, syntheticReceiptAnswer } from "../fixtures/receipt";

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
  const deps: ReceiptRequestDependencies = {
    enabled: vi.fn(() => true),
    pdfSupported: vi.fn(() => true),
    isMember: vi.fn(async () => true),
    limits: createReceiptLimits({ perUser: [{ max: 10, windowMs: 600_000 }], instanceDaily: 100 }),
    read: vi.fn((context, file, at) => readReceiptDraft(context, file, { extractor, now: at })),
    now: () => now,
    ...overrides,
  };
  return { deps, extractor };
}

describe("reading a receipt for the expense form", () => {
  it("returns form values, warnings and the Warsaw day of the read only", async () => {
    const { deps, extractor } = dependencies();
    const response = await readReceiptForForm("ala", form(png()), deps);
    expect(response).toEqual({
      ok: true,
      values: { amount: "123,45", title: "Sklep Testowy Sp. z o.o.", category: "food", expenseDate: "2026-03-14" },
      warnings: [],
      today: "2026-03-20",
    });
    expect(extractor.calls).toBe(1);
    expect(deps.isMember).toHaveBeenCalledWith("ala", "dom-1");
    expect(deps.read).toHaveBeenCalledWith({ userId: "ala", householdId: "dom-1" }, { bytes: syntheticPng, mediaType: "image/png" }, now);
  });

  it("gives the day of the same instant the draft was checked against, across midnight in Warsaw", async () => {
    // 23:00:01 UTC on 30 November is already 1 December in Warsaw.
    const midnight = new Date("2026-11-30T23:00:01Z");
    const extractor = createFakeExtractor({ ...syntheticReceiptAnswer, purchaseDate: "2026-12-01" });
    const { deps } = dependencies({ now: () => midnight, read: (context, file, at) => readReceiptDraft(context, file, { extractor, now: at }) });
    const response = await readReceiptForForm("ala", form(png()), deps);
    expect(response).toMatchObject({ ok: true, today: "2026-12-01", values: { expenseDate: "2026-12-01" } });
  });

  it("does not call the provider when the feature is off", async () => {
    const { deps, extractor } = dependencies({ enabled: () => false });
    expect(await readReceiptForForm("ala", form(png()), deps)).toMatchObject({ ok: false, error: "Odczyt paragonów jest wyłączony. Wpisz dane ręcznie." });
    expect(deps.isMember).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("refuses a household without active membership before reading the file", async () => {
    const { deps, extractor } = dependencies({ isMember: vi.fn(async () => false) });
    const file = png();
    const arrayBuffer = vi.spyOn(file, "arrayBuffer");
    expect(await readReceiptForForm("ala", form(file), deps)).toMatchObject({ ok: false, error: "To gospodarstwo jest już niedostępne.", status: 403 });
    expect(await readReceiptForForm("ala", form(png(), ""), deps)).toMatchObject({ ok: false, error: "To gospodarstwo jest już niedostępne." });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("checks the size before copying the bytes", async () => {
    const { deps, extractor } = dependencies();
    const large = new File([new Uint8Array(receiptMaxBytes + 1)], "duzy.png", { type: "image/png" });
    const arrayBuffer = vi.spyOn(large, "arrayBuffer");
    expect(await readReceiptForForm("ala", form(large), deps)).toMatchObject({ ok: false, error: "Plik jest za duży. Maksymalny rozmiar to 5 MB." });
    expect(arrayBuffer).not.toHaveBeenCalled();
    for (const missing of [new File([], "pusty.png", { type: "image/png" }), "tekst", null]) {
      expect(await readReceiptForForm("ala", form(missing), deps)).toMatchObject({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." });
    }
    expect(extractor.calls).toBe(0);
  });

  it("rejects a file whose bytes do not match its type without using the limit", async () => {
    const limits = { take: vi.fn(() => ({ allowed: true as const })) };
    const { deps, extractor } = dependencies({ limits });
    const fake = new File([syntheticPdf], "paragon.png", { type: "image/png" });
    expect(await readReceiptForForm("ala", form(fake), deps)).toMatchObject({ ok: false, error: "Wybierz zdjęcie JPG, PNG lub WebP albo plik PDF." });
    expect(limits.take).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("refuses a PDF the provider cannot read before the limits", async () => {
    const limits = { take: vi.fn(() => ({ allowed: true as const })) };
    const { deps, extractor } = dependencies({ limits, pdfSupported: () => false });
    const pdf = new File([syntheticPdf], "faktura.pdf", { type: "application/pdf" });
    expect(await readReceiptForForm("ala", form(pdf), deps)).toMatchObject({ ok: false, error: "Ten dostawca nie obsługuje PDF. Wybierz zdjęcie paragonu." });
    expect(limits.take).not.toHaveBeenCalled();
    expect(extractor.calls).toBe(0);
  });

  it("trusts the bytes when the browser gave no type", async () => {
    const { deps } = dependencies();
    const untyped = new File([syntheticJpeg], "IMG_0001", { type: "" });
    expect(await readReceiptForForm("ala", form(untyped), deps)).toMatchObject({ ok: true });
    expect(deps.read).toHaveBeenCalledWith(expect.anything(), { bytes: syntheticJpeg, mediaType: "image/jpeg" }, now);
  });

  it("stops at the per-person limit before the paid request", async () => {
    const { deps, extractor } = dependencies({ limits: createReceiptLimits({ perUser: [{ max: 2, windowMs: 600_000 }], instanceDaily: 100 }) });
    expect((await readReceiptForForm("ala", form(png()), deps)).ok).toBe(true);
    expect((await readReceiptForForm("ala", form(png()), deps)).ok).toBe(true);
    expect(await readReceiptForForm("ala", form(png()), deps)).toEqual({
      ok: false, status: 429, error: "Wykorzystano limit odczytów paragonów. Spróbuj ponownie za 10 min albo wpisz dane ręcznie.",
    });
    expect(extractor.calls).toBe(2);
    expect((await readReceiptForForm("ola", form(png()), deps)).ok).toBe(true);
  });

  it("stops at the instance's daily limit, whoever asks", async () => {
    const { deps, extractor } = dependencies({ limits: createReceiptLimits({ perUser: [{ max: 10, windowMs: 600_000 }], instanceDaily: 2 }) });
    expect((await readReceiptForForm("ala", form(png()), deps)).ok).toBe(true);
    expect((await readReceiptForForm("ola", form(png()), deps)).ok).toBe(true);
    expect(await readReceiptForForm("ewa", form(png()), deps)).toMatchObject({
      ok: false, status: 429, error: "Wykorzystano dzienny limit odczytów paragonów w tej aplikacji. Spróbuj ponownie za 24 godz. albo wpisz dane ręcznie.",
    });
    expect(extractor.calls).toBe(2);
  });

  it("passes on only the Polish message when the provider fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing = { provider: "fake", model: "fake", extract: async () => { throw new Error("HTTP 500 secret body"); } };
    const { deps } = dependencies({ read: (context, file) => readReceiptDraft(context, file, { extractor: failing }) });
    expect(await readReceiptForForm("ala", form(png()), deps)).toEqual({ ok: false, status: 502, error: "Nie udało się odczytać paragonu. Wpisz dane ręcznie." });
    warn.mockRestore();
  });
});

describe("POST /budzet/paragon", () => {
  const origin = "http://localhost:3000";

  function httpDependencies(overrides: Partial<ReceiptHttpDependencies> = {}) {
    const { deps, extractor } = dependencies();
    return { deps: { ...deps, userId: vi.fn(async () => "ala"), ...overrides } satisfies ReceiptHttpDependencies, extractor };
  }

  function post(body: FormData | null, headers: Record<string, string> = {}) {
    return new Request(`${origin}/budzet/paragon`, {
      method: "POST",
      body,
      headers: { host: "localhost:3000", origin, "sec-fetch-site": "same-origin", ...headers },
    });
  }

  async function sized(body: FormData, headers: Record<string, string> = {}) {
    // `new Request` with FormData sets no Content-Length; a browser does.
    const encoded = new Request(origin, { method: "POST", body });
    const bytes = await encoded.arrayBuffer();
    return new Request(`${origin}/budzet/paragon`, {
      method: "POST",
      body: bytes,
      headers: {
        host: "localhost:3000", origin, "sec-fetch-site": "same-origin",
        "content-type": encoded.headers.get("content-type") ?? "", "content-length": String(bytes.byteLength), ...headers,
      },
    });
  }

  it("reads a receipt and answers JSON that is never cached", async () => {
    const { deps } = httpDependencies();
    const response = await handleReceiptPost(await sized(form(png())), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ ok: true, values: { amount: "123,45" }, today: "2026-03-20" });
  });

  it("answers 401 without a session", async () => {
    const { deps, extractor } = httpDependencies({ userId: async () => null });
    const response = await handleReceiptPost(await sized(form(png())), deps);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "Sesja wygasła. Zaloguj się ponownie." });
    expect(extractor.calls).toBe(0);
  });

  it.each([
    ["another site", { origin: "https://zly.example" }],
    ["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
    ["no Origin", { origin: "" }],
    ["a forged forwarded host", { "x-forwarded-host": "zly.example" }],
  ])("answers 403 for %s before looking at the session", async (_, headers) => {
    const { deps } = httpDependencies();
    const response = await handleReceiptPost(await sized(form(png()), headers), deps);
    expect(response.status).toBe(403);
    expect(deps.userId).not.toHaveBeenCalled();
  });

  it("follows the forwarded host behind a proxy", () => {
    expect(sameOrigin(new Headers({ host: "127.0.0.1:3000", "x-forwarded-host": "dom.example", origin: "https://dom.example" }))).toBe(true);
    expect(sameOrigin(new Headers({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(true);
  });

  it("answers 413 for a missing or too large Content-Length without reading the body", async () => {
    const { deps, extractor } = httpDependencies();
    const unsized = post(form(png()));
    const formData = vi.spyOn(unsized, "formData");
    expect((await handleReceiptPost(unsized, deps)).status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
    const large = await sized(form(png()), { "content-length": String(receiptMaxRequestBytes + 1) });
    expect((await handleReceiptPost(large, deps)).status).toBe(413);
    expect(extractor.calls).toBe(0);
  });

  it("hides provider details and keeps the Polish message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing = { provider: "fake", model: "fake", extract: async () => { throw new Error("HTTP 500 secret body"); } };
    const { deps } = httpDependencies({ read: (context, file) => readReceiptDraft(context, file, { extractor: failing }) });
    const response = await handleReceiptPost(await sized(form(png())), deps);
    expect(response.status).toBe(502);
    expect(await response.text()).toBe(JSON.stringify({ ok: false, error: "Nie udało się odczytać paragonu. Wpisz dane ręcznie." }));
    warn.mockRestore();
  });
});
