// Hand-made JPEGs for the tests of recipe photos. The structure is real; the picture itself is random bytes. No real photos.
import { randomBytes } from "node:crypto";
import type { RecipePhoto } from "../../src/modules/kitchen/photo/form";

export const jpegSegment = (marker: number, body: Uint8Array | string) => {
  const content = typeof body === "string" ? Buffer.from(body, "latin1") : Buffer.from(body);
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([head, content]);
};

const table = jpegSegment(0xdb, Buffer.alloc(65, 1));
const huffman = jpegSegment(0xc4, Buffer.concat([Buffer.from([0, 1]), Buffer.alloc(16)]));
export const jpegFrame = (width: number, height: number, marker = 0xc0) =>
  jpegSegment(marker, Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]));
export const jpegScan = (data: Uint8Array) => Buffer.concat([jpegSegment(0xda, Buffer.from([3, 1, 0, 2, 0, 3, 0, 0, 63, 0])), data]);
const start = Buffer.from([0xff, 0xd8]);
const end = Buffer.from([0xff, 0xd9]);
/** Compressed-looking data: no 0xff in it. */
const noise = (length: number) => randomBytes(length).map((byte) => byte === 0xff ? 0xfe : byte);

/** A JPEG of about `size` bytes; `extra` goes right after its start, where cameras put their data. */
export function syntheticJpeg({ width = 1200, height = 900, size = 700, extra = [] as Uint8Array[] } = {}) {
  const frame = [table, jpegFrame(width, height), huffman];
  const used = Buffer.concat(frame).length + 2 + 14 + 2;
  return Buffer.concat([start, ...extra, ...frame, jpegScan(noise(Math.max(1, size - used))), end]);
}

/** A stored photo with its thumbnail. */
export function syntheticPhoto({ size = 700, thumbnailSize = 300, width = 1200, height = 900 } = {}): RecipePhoto {
  return { photo: syntheticJpeg({ width, height, size }), thumbnail: syntheticJpeg({ width: 320, height: 240, size: thumbnailSize }), width, height };
}

/** The fields the browser sends for a chosen photo. */
export function photoForm(photo: Uint8Array = syntheticJpeg(), thumbnail: Uint8Array = syntheticJpeg({ width: 320, height: 240, size: 300 })) {
  const file = (bytes: Uint8Array, name: string) => new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
  return { photoChange: "set", photo: file(photo, "zdjecie.jpg"), photoThumbnail: file(thumbnail, "miniatura.jpg") };
}

/** EXIF as a phone writes it: the camera's name, the orientation and the place (52°13'47" N, 21°0'42" E). */
export function gpsExif() {
  const entry = (tag: number, type: number, count: number, value: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt16BE(tag, 0);
    head.writeUInt16BE(type, 2);
    head.writeUInt32BE(count, 4);
    return Buffer.concat([head, Buffer.concat([value, Buffer.alloc(4)]).subarray(0, 4)]);
  };
  const number = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const directory = (entries: Buffer[]) => Buffer.concat([Buffer.from([0, entries.length]), ...entries, number(0)]);
  const rationals = (values: number[]) => Buffer.concat(values.flatMap((value) => [number(value), number(1)]));
  // Offsets count from the TIFF header: 8 bytes of it, the first directory (2 + 3 × 12 + 4), then the texts and the place.
  const make = Buffer.from("TestCam GPS\0", "latin1");
  const makeAt = 8 + 42;
  const gpsAt = makeAt + make.length;
  const valuesAt = gpsAt + 2 + 4 * 12 + 4;
  return Buffer.concat([
    Buffer.from("Exif\0\0MM\0*", "latin1"), number(8),
    directory([entry(0x010f, 2, make.length, number(makeAt)), entry(0x0112, 3, 1, Buffer.from([0, 6])), entry(0x8825, 4, 1, number(gpsAt))]),
    make,
    directory([entry(1, 2, 2, Buffer.from("N\0")), entry(2, 5, 3, number(valuesAt)), entry(3, 2, 2, Buffer.from("E\0")), entry(4, 5, 3, number(valuesAt + 24))]),
    rationals([52, 13, 47]), rationals([21, 0, 42]),
  ]);
}
