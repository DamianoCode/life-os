/** Not a JPEG this app keeps: another format, damaged, cut off, or of a kind browsers do not show. */
export class JpegError extends Error {}

const adobeBytes = 12;
/** Far above what encoders write (about ten); a small file with thousands would keep a browser busy for minutes. */
const maxScans = 64;

const enum Marker {
  Tem = 0x01, Sof0 = 0xc0, Sof1 = 0xc1, Sof2 = 0xc2, Dht = 0xc4, Rst0 = 0xd0, Rst7 = 0xd7, Soi = 0xd8, Eoi = 0xd9,
  Sos = 0xda, Dqt = 0xdb, Dri = 0xdd, App0 = 0xe0, App14 = 0xee, App15 = 0xef, Com = 0xfe,
}

export type CleanJpeg = { bytes: Buffer; width: number; height: number };

/**
 * The same picture without anything a picture does not need: EXIF (with the place it was taken), XMP, colour profiles,
 * embedded previews, comments and whatever follows the end. Only the segments decoding needs are copied, so an unknown one
 * cannot get through. The compressed data itself is not decoded. One pass over the bytes; throws `JpegError`.
 */
export function cleanJpeg(input: Uint8Array): CleanJpeg {
  const source = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (source.length < 4 || source[0] !== 0xff || source[1] !== Marker.Soi) throw new JpegError("Not a JPEG");
  const kept: Buffer[] = [source.subarray(0, 2)];
  let size: { width: number; height: number; components: number } | null = null;
  let scans = 0;
  let at = 2;

  while (true) {
    if (source[at] !== 0xff) throw new JpegError("No marker");
    // Any number of 0xff may stand before a marker.
    while (source[at] === 0xff) at++;
    const marker = source[at++];
    if (marker === Marker.Eoi) break;
    if (marker === Marker.Tem) continue;
    // Also `undefined`, past the end.
    if (!(marker >= Marker.Sof0) || (marker >= Marker.Rst0 && marker <= Marker.Soi)) throw new JpegError("Unexpected marker");

    if (at + 2 > source.length) throw new JpegError("Cut off");
    const length = source.readUInt16BE(at);
    const end = at + length;
    if (length < 2 || end > source.length) throw new JpegError("Cut off");
    const body = source.subarray(at + 2, end);
    at = end;

    switch (marker) {
      case Marker.Sof0: case Marker.Sof1: case Marker.Sof2:
        if (size) throw new JpegError("Two pictures");
        size = frame(body);
        break;
      case Marker.Dqt: case Marker.Dht: case Marker.Dri:
        break;
      case Marker.App14:
        // Says how the colours are stored; without it some pictures come out in wrong ones. Exactly its own fields.
        if (body.length < adobeBytes || body.toString("latin1", 0, 5) !== "Adobe") continue;
        kept.push(segment(marker, body.subarray(0, adobeBytes)));
        continue;
      case Marker.Sos: {
        if (!size || body.length < 1 || body[0] < 1 || body[0] > size.components || body.length !== 4 + 2 * body[0]) throw new JpegError("Bad scan");
        if (++scans > maxScans) throw new JpegError("Too many scans");
        at = scanEnd(source, end);
        kept.push(segment(marker, body), source.subarray(end, at));
        continue;
      }
      default:
        if ((marker >= Marker.App0 && marker <= Marker.App15) || marker === Marker.Com) continue;
        throw new JpegError("Unsupported kind of JPEG");
    }
    kept.push(segment(marker, body));
  }
  if (!size || scans === 0) throw new JpegError("No picture");
  kept.push(Buffer.from([0xff, Marker.Eoi]));
  return { bytes: Buffer.concat(kept), width: size.width, height: size.height };
}

function segment(marker: number, body: Buffer) {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

function frame(body: Buffer) {
  if (body.length < 6) throw new JpegError("Bad frame");
  const [height, width, components] = [body.readUInt16BE(1), body.readUInt16BE(3), body[5]];
  if (body[0] !== 8 || ![1, 3, 4].includes(components) || body.length !== 6 + 3 * components) throw new JpegError("Unsupported kind of JPEG");
  // Zero height means "said after the first scan", which browsers do not support either.
  if (width === 0 || height === 0) throw new JpegError("No size");
  return { width, height, components };
}

/** Where the compressed data ends: at the first marker that is neither an escaped 0xff nor a restart. */
function scanEnd(source: Buffer, start: number) {
  let at = start;
  while (true) {
    at = source.indexOf(0xff, at);
    if (at < 0 || at + 1 >= source.length) throw new JpegError("Cut off");
    const next = source[at + 1];
    if (next !== 0 && !(next >= Marker.Rst0 && next <= Marker.Rst7)) return at;
    at += 2;
  }
}
