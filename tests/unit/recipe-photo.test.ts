import { describe, expect, it, vi } from "vitest";
import { encodeWithin, photoSteps, setPhotoFields, thumbnailSteps } from "../../src/app/_recipes/photo-image";
import { readPhotoChange, photoMessages } from "../../src/modules/kitchen/photo/form";
import { recipePhotoHref } from "../../src/modules/kitchen/photo/href";
import { handlePhotoGet } from "../../src/modules/kitchen/photo/http";
import { cleanJpeg, JpegError } from "../../src/modules/kitchen/photo/jpeg";
import { photoLimits } from "../../src/modules/kitchen/photo/limits";
import { gpsExif, jpegFrame, jpegScan, jpegSegment, photoForm, syntheticJpeg } from "../fixtures/photo";

const refused = (bytes: Uint8Array) => {
  try {
    cleanJpeg(bytes);
  } catch (error) {
    if (error instanceof JpegError) return error.message;
    throw error;
  }
  return null;
};

describe("a JPEG from outside", () => {
  it("comes out without the place, the camera, comments, profiles, previews and anything after its end", () => {
    const plain = syntheticJpeg({ size: 5000 });
    const adobe = jpegSegment(0xee, Buffer.from("Adobe\0\x64\0\0\0\0\x01", "latin1"));
    const extra = [
      jpegSegment(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"), jpegSegment(0xe1, gpsExif()), jpegSegment(0xe1, "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta GPSLatitude/>"),
      jpegSegment(0xe2, "ICC_PROFILE\0tajne"), jpegSegment(0xe2, "MPF\0tajne"), jpegSegment(0xed, "Photoshop 3.0\0tajne"), jpegSegment(0xfe, "komentarz: tajne"),
      jpegSegment(0xee, "Inne\0tajne dane"), adobe,
    ];
    const dirty = Buffer.concat([plain.subarray(0, 2), ...extra, plain.subarray(2), Buffer.from("tajne po obrazie"), syntheticJpeg()]);
    expect(dirty.toString("latin1")).toContain("TestCam GPS");
    const { bytes, width, height } = cleanJpeg(dirty);
    expect({ width, height }).toEqual({ width: 1200, height: 900 });
    // The picture byte for byte, and of the rest only how its colours are stored.
    expect(bytes.equals(Buffer.concat([plain.subarray(0, 2), adobe, plain.subarray(2)]))).toBe(true);
    expect(cleanJpeg(bytes).bytes.equals(bytes)).toBe(true);
  });

  it("loses what hides behind the Adobe fields and between scans", () => {
    const [plain, second] = [syntheticJpeg({ size: 900 }), jpegScan(Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]))];
    const longAdobe = jpegSegment(0xee, Buffer.from("Adobe\0\x64\0\0\0\0\x01tajne", "latin1"));
    const { bytes } = cleanJpeg(Buffer.concat([plain.subarray(0, 2), longAdobe, plain.subarray(2, -2), jpegSegment(0xfe, "tajne"), Buffer.from([0xff, 0xff]), second, plain.subarray(-2)]));
    expect(bytes.toString("latin1")).not.toContain("tajne");
    expect(bytes.subarray(-second.length - 2, -2).equals(second)).toBe(true);
  });

  it("is refused when it is something else or browsers would not show it", () => {
    const [head, tail] = [Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xd9])];
    const scan = jpegScan(Buffer.from([1, 2, 3]));
    const made = (...parts: Buffer[]) => Buffer.concat([head, ...parts, tail]);
    expect(refused(made(jpegFrame(10, 10), scan))).toBeNull();
    for (const [what, bytes] of Object.entries({
      empty: Buffer.alloc(0), png: Buffer.from("\x89PNG\r\n\x1a\n0000", "latin1"), html: Buffer.from("<svg onload=alert(1)>"), "only a start": head,
      "no frame": made(scan), "no scan": made(jpegFrame(10, 10)), "zero width": made(jpegFrame(0, 10), scan), "zero height": made(jpegFrame(10, 0), scan),
      "two frames": made(jpegFrame(10, 10), jpegFrame(9000, 9000), scan), arithmetic: made(jpegFrame(10, 10, 0xc9), scan), lossless: made(jpegFrame(10, 10, 0xc3), scan),
      "12 bits": made(jpegSegment(0xc1, Buffer.from([12, 0, 9, 0, 9, 1, 1, 0x11, 0])), scan), "short frame": made(jpegSegment(0xc0, Buffer.from([8, 0])), scan),
      "a start inside": made(head, jpegFrame(10, 10), scan), "length below two": Buffer.concat([head, Buffer.from([0xff, 0xe1, 0, 1]), jpegFrame(10, 10), scan, tail]),
      "bytes between segments": Buffer.concat([head, jpegFrame(10, 10), Buffer.from("x"), scan, tail]),
      "a scan of too many colours": made(jpegFrame(10, 10), jpegSegment(0xda, Buffer.from([4, 1, 0, 2, 0, 3, 0, 4, 0, 0, 63, 0]))),
      "thousands of scans": made(jpegFrame(1200, 1200, 0xc2), ...Array.from({ length: 2000 }, () => scan)),
    })) expect(refused(bytes), what).not.toBeNull();
  });

  it("is refused wherever it is cut off", () => {
    const whole = syntheticJpeg({ size: 400, extra: [jpegSegment(0xe1, gpsExif())] });
    for (let length = 0; length < whole.length; length++) expect(refused(whole.subarray(0, length)), `${length} bytes`).not.toBeNull();
    expect(refused(whole)).toBeNull();
  });

  it("damaged at random gives an answer or a refusal, never another error, and quickly", () => {
    const whole = syntheticJpeg({ size: 600, extra: [jpegSegment(0xe1, gpsExif())] });
    let seed = 7;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const started = performance.now();
    for (let round = 0; round < 20_000; round++) {
      const damaged = Buffer.from(whole);
      for (let hits = 1 + next(6); hits > 0; hits--) damaged[next(damaged.length)] = [0xff, 0xd8, 0xd9, 0xda, 0, next(256)][next(6)];
      refused(damaged);
    }
    // The largest accepted size, all markers: one pass, whatever is inside.
    for (const byte of [0xff, 0x00]) refused(Buffer.concat([syntheticJpeg().subarray(0, -2), Buffer.alloc(photoLimits.photo.maxBytes, byte)]));
    refused(Buffer.concat([Buffer.from([0xff, 0xd8]), ...Array.from({ length: 100_000 }, () => Buffer.from([0xff, 0xe1, 0, 2]))]));
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe("the photo in a form", () => {
  const form = (fields: Record<string, string | File>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  };
  const errorOf = async (fields: Record<string, string | File>) => {
    const result = await readPhotoChange(form(fields));
    return result.success ? null : result.error;
  };

  it("stays as it is unless the form says otherwise", async () => {
    expect(await readPhotoChange(form({}))).toEqual({ success: true, data: { kind: "keep" } });
    expect(await readPhotoChange(form({ ...photoForm(), photoChange: "keep" }))).toEqual({ success: true, data: { kind: "keep" } });
    expect(await readPhotoChange(form({ photoChange: "remove" }))).toEqual({ success: true, data: { kind: "remove" } });
  });

  it("is stored cleaned, with the size read from its bytes", async () => {
    const plain = syntheticJpeg({ width: 900, height: 1200, size: 3000 });
    const dirty = Buffer.concat([plain.subarray(0, 2), jpegSegment(0xe1, gpsExif()), plain.subarray(2)]);
    const result = await readPhotoChange(form(photoForm(dirty)));
    expect(result).toMatchObject({ success: true, data: { kind: "set", photo: { width: 900, height: 1200 } } });
    expect(result.success && result.data.kind === "set" && result.data.photo.photo.equals(plain)).toBe(true);
  });

  it("is held to the limits, whatever the file is called", async () => {
    const { photo, thumbnail } = photoLimits;
    expect(await errorOf(photoForm(syntheticJpeg({ size: photo.maxBytes }), syntheticJpeg({ width: 320, height: 1, size: thumbnail.maxBytes })))).toBeNull();
    expect(await errorOf(photoForm(syntheticJpeg({ size: photo.maxBytes + 1 })))).toBe(photoMessages.tooLarge);
    expect(await errorOf(photoForm(undefined, syntheticJpeg({ width: 320, height: 240, size: thumbnail.maxBytes + 1 })))).toBe(photoMessages.tooLarge);
    expect(await errorOf(photoForm(syntheticJpeg({ width: photo.maxSide + 1, height: 1 })))).toBe(photoMessages.tooLarge);
    expect(await errorOf(photoForm(undefined, syntheticJpeg({ width: 1, height: thumbnail.maxSide + 1 })))).toBe(photoMessages.tooLarge);
    expect(await errorOf(photoForm(Buffer.from("<html>")))).toBe(photoMessages.invalid);
    expect(await errorOf({ photoChange: "set", photo: "tekst", photoThumbnail: "tekst" })).toBe(photoMessages.invalid);
    expect(await errorOf({ photoChange: "set", photo: photoForm().photo })).toBe(photoMessages.invalid);
  });

  it("goes under the names the server reads", async () => {
    const { photo, photoThumbnail: thumbnail } = photoForm();
    const data = new FormData();
    setPhotoFields(data, { photo, thumbnail, width: 1200, height: 900 });
    expect(await readPhotoChange(data)).toMatchObject({ success: true, data: { kind: "set" } });
  });
});

describe("making the photo small enough", () => {
  /** An encoder whose files get smaller with the quality, and the qualities it was asked for. */
  const encoder = (bytesAtFull: number) => {
    const asked: number[] = [];
    return { asked, encode: (quality: number) => { asked.push(quality); return { length: Math.round(bytesAtFull * quality) }; } };
  };

  it("keeps the best quality when it fits the usual size, and goes down a step at a time when not", () => {
    const usual = encoder(200 * 1024);
    encodeWithin(usual.encode, photoSteps);
    expect(usual.asked).toEqual([photoSteps[0].quality]);
    const detailed = encoder(500 * 1024);
    expect(encodeWithin(detailed.encode, photoSteps).length).toBeLessThanOrEqual(photoLimits.photo.maxBytes);
    expect(detailed.asked).toEqual(photoSteps.slice(0, 3).map(({ quality }) => quality));
  });

  it("never gives more than the limit, and says so when nothing helps", () => {
    for (const [steps, limit] of [[photoSteps, photoLimits.photo.maxBytes], [thumbnailSteps, photoLimits.thumbnail.maxBytes]] as const) {
      expect(steps.map(({ quality }) => quality)).toEqual(steps.map(({ quality }) => quality).sort((a, b) => b - a));
      for (const { upTo } of steps) expect(upTo).toBeLessThanOrEqual(limit);
      expect(encodeWithin(encoder(limit * 4).encode, steps).length).toBeLessThanOrEqual(limit);
      expect(() => encodeWithin(encoder(limit * 6).encode, steps)).toThrow();
    }
  });

  it("fits a Server Action's default 1 MB together with the longest recipe", () => {
    const longestRecipe = 20_000 * 3 + 200 * (120 + 120 + 200) * 3;
    expect(photoLimits.photo.maxBytes + photoLimits.thumbnail.maxBytes + longestRecipe).toBeLessThan(1024 * 1024 - 20 * 1024);
  });
});

describe("GET /przepisy/zdjecie", () => {
  const id = "0b9f0a52-6d2f-4a55-9d0e-1f2a3b4c5d6e";
  const get = (params: { id: string; size: string }, userId: string | null = "u", read = vi.fn(async () => Buffer.from("obraz") as Buffer | null)) =>
    handlePhotoGet(new Request("http://localhost/x"), params, { userId: async () => userId, read }).then((response) => ({ response, read }));

  it("gives the picture to keep for a week, only to this browser and only to the app's own pages", async () => {
    const { response, read } = await get({ id, size: "male" });
    expect(read).toHaveBeenCalledWith("u", id, "male");
    expect(Object.fromEntries(response.headers)).toEqual({
      "cache-control": "private, max-age=604800, immutable", "content-length": "5", "content-type": "image/jpeg",
      "cross-origin-resource-policy": "same-origin", "x-content-type-options": "nosniff",
    });
    expect(await response.text()).toBe("obraz");
    expect(recipePhotoHref(id, "male")).toBe(`/przepisy/zdjecie/${id}/male`);
  });

  it("answers alike when signed out, for an unknown photo and for a wrong address, and never to be kept", async () => {
    const answers = [
      await get({ id, size: "duze" }, null), await get({ id, size: "duze" }, "u", vi.fn(async () => null)),
      await get({ id: "../etc", size: "duze" }), await get({ id, size: "wielkie" }),
    ];
    const seen = await Promise.all(answers.map(async ({ response }) => JSON.stringify([response.status, [...response.headers], await response.text()])));
    expect(new Set(seen).size).toBe(1);
    expect(answers[0].response.status).toBe(404);
    expect(answers[0].response.headers.get("cache-control")).toBe("no-store");
    // Without a session or with a wrong address the database is not asked.
    for (const index of [0, 2, 3]) expect(answers[index].read).not.toHaveBeenCalled();
  });
});
