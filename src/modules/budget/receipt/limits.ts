import { ReceiptError } from "./errors";

/**
 * Every limit of receipt reading lives here, so the UI (step 2) can show the same values.
 * 5 MiB raw is about 7 MB in base64, below Anthropic's 10 MB (base64-encoded) per-image limit
 * on the Claude API (https://platform.claude.com/docs/en/build-with-claude/vision, "Request limits").
 *
 * Step 2 (server action): Next.js accepts at most 1 MB of Server Action body by default, so
 * `serverActions.bodySizeLimit` must be at least this limit plus the multipart overhead, and the
 * action should check `File.size` before calling `arrayBuffer()`.
 */
export const receiptMaxBytes = 5 * 1024 * 1024;
export const receiptRequestTimeoutMs = 30_000;
export const receiptMediaTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type ReceiptMediaType = (typeof receiptMediaTypes)[number];

export type ReceiptFile = { bytes: Uint8Array; mediaType: string };
export type CheckedReceiptFile = { bytes: Uint8Array; mediaType: ReceiptMediaType };

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0));

/** Recognises an allowed type from the file's leading bytes; `null` for anything else. */
export function sniffReceiptMediaType(bytes: Uint8Array): ReceiptMediaType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  return null;
}

function declaredMediaType(mediaType: string) {
  const type = mediaType.split(";")[0].trim().toLowerCase();
  return type === "image/jpg" || type === "image/pjpeg" ? "image/jpeg" : type;
}

/**
 * Checks size, the declared type and the magic bytes before any provider sees the file.
 * The declared type (from the browser) must agree with the bytes.
 */
export function checkReceiptFile(file: ReceiptFile): CheckedReceiptFile {
  if (file.bytes.length === 0) throw new ReceiptError("empty_file", "Plik jest pusty.");
  if (file.bytes.length > receiptMaxBytes) {
    throw new ReceiptError("too_large", `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.`);
  }
  const detected = sniffReceiptMediaType(file.bytes);
  if (!detected || detected !== declaredMediaType(file.mediaType)) {
    throw new ReceiptError("unsupported_type", "Wybierz zdjęcie JPG, PNG lub WebP albo plik PDF.");
  }
  return { bytes: file.bytes, mediaType: detected };
}
