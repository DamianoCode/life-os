import { describe, expect, it } from "vitest";
import { ReceiptError } from "../../src/modules/budget/receipt/errors";
import { checkReceiptFile, receiptMaxBytes, sniffReceiptMediaType } from "../../src/modules/budget/receipt/limits";
import { syntheticJpeg, syntheticPdf, syntheticPng, syntheticWebp } from "../fixtures/receipt";

const failure = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof ReceiptError) return error.code;
    throw error;
  }
  return "ok";
};

describe("receipt file allowlist", () => {
  it.each([
    [syntheticJpeg, "image/jpeg"],
    [syntheticPng, "image/png"],
    [syntheticWebp, "image/webp"],
    [syntheticPdf, "application/pdf"],
  ])("recognises %#: %s by its magic bytes", (bytes, mediaType) => {
    expect(sniffReceiptMediaType(bytes)).toBe(mediaType);
    expect(checkReceiptFile({ bytes, mediaType })).toEqual({ bytes, mediaType });
  });

  it("accepts image/jpg and parameters in the declared type", () => {
    expect(checkReceiptFile({ bytes: syntheticJpeg, mediaType: "IMAGE/JPG" }).mediaType).toBe("image/jpeg");
    expect(checkReceiptFile({ bytes: syntheticPdf, mediaType: "application/pdf; charset=binary" }).mediaType).toBe("application/pdf");
  });

  it("trusts the bytes when the browser declared no type", () => {
    expect(checkReceiptFile({ bytes: syntheticJpeg, mediaType: "" }).mediaType).toBe("image/jpeg");
    expect(checkReceiptFile({ bytes: syntheticPdf, mediaType: " " }).mediaType).toBe("application/pdf");
    expect(failure(() => checkReceiptFile({ bytes: new TextEncoder().encode("<svg/>"), mediaType: "" }))).toBe("unsupported_type");
  });

  it("rejects a declared type that the bytes do not confirm", () => {
    expect(failure(() => checkReceiptFile({ bytes: syntheticPdf, mediaType: "image/png" }))).toBe("unsupported_type");
    expect(failure(() => checkReceiptFile({ bytes: new TextEncoder().encode("<svg/>"), mediaType: "image/svg+xml" }))).toBe("unsupported_type");
    expect(failure(() => checkReceiptFile({ bytes: new TextEncoder().encode("GIF89a"), mediaType: "image/gif" }))).toBe("unsupported_type");
    expect(failure(() => checkReceiptFile({ bytes: new TextEncoder().encode("RIFFxxxxAVI "), mediaType: "image/webp" }))).toBe("unsupported_type");
  });

  it("keeps the largest allowed image under Anthropic's 10 MB base64 per-image limit", () => {
    expect(Math.ceil(receiptMaxBytes / 3) * 4).toBeLessThan(10 * 1000 * 1000);
  });

  it("rejects empty files and files above the size limit", () => {
    expect(failure(() => checkReceiptFile({ bytes: new Uint8Array(), mediaType: "image/png" }))).toBe("empty_file");
    const large = new Uint8Array(receiptMaxBytes + 1);
    large.set(syntheticPng);
    expect(failure(() => checkReceiptFile({ bytes: large, mediaType: "image/png" }))).toBe("too_large");
    const atLimit = new Uint8Array(receiptMaxBytes);
    atLimit.set(syntheticPng);
    expect(failure(() => checkReceiptFile({ bytes: atLimit, mediaType: "image/png" }))).toBe("ok");
  });
});
