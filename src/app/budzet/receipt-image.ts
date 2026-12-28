import { receiptImageMaxSide, receiptImageQuality, receiptMaxBytes } from "../../modules/budget/receipt/limits";

/** Size after shrinking the longer side to `maxSide`; smaller images keep their size. */
export function scaledSize(width: number, height: number, maxSide = receiptImageMaxSide) {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const maxMegabytes = receiptMaxBytes / 1024 / 1024;
const typesByExtension: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
};

/** Some Android pickers give no type; the extension then names it (the server still checks the bytes). */
export function withReceiptType(file: File): File {
  if (file.type) return file;
  const type = typesByExtension[file.name.split(".").pop()?.toLowerCase() ?? ""];
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file;
}

/** Upright size of the photo, without decoding its pixels: browsers apply EXIF orientation to `naturalWidth`. */
async function uprightSize(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Image did not load"));
      image.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decodes straight to the target size, so a 48 MP photo never becomes a full-size bitmap. */
async function decodeAt(file: File, width: number, height: number) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image", resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
  } catch {
    // A browser without the resize options decodes at full size; the canvas below still scales it.
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }
}

/**
 * At once, not with `toBlob`: Chromium encodes there only in the page's idle time, and on a slow phone that is busy in
 * every frame a photo then took 4–7 s instead of about 50 ms (measured on a computer, 2000×1500).
 */
function encodeJpeg(canvas: HTMLCanvasElement) {
  const [head, data] = canvas.toDataURL("image/jpeg", receiptImageQuality).split(",");
  // An empty or too large canvas gives "data:,", a browser without JPEG gives a PNG.
  if (head !== "data:image/jpeg;base64" || !data) throw new Error("JPEG encoding failed");
  return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
}

/** Draws the photo upright (EXIF orientation applied) on white and encodes it as JPEG. */
export async function shrinkImage(file: File): Promise<File> {
  const natural = await uprightSize(file);
  const { width, height } = scaledSize(natural.width, natural.height);
  const bitmap = await decodeAt(file, width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D canvas");
    // A transparent PNG would turn black in JPEG.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
  } finally {
    // Freed before encoding, so the bitmap and the JPEG are not in memory together.
    bitmap.close();
  }
  return new File([encodeJpeg(canvas)], "paragon.jpg", { type: "image/jpeg" });
}

/**
 * Prepares the chosen file for upload. A photo is shrunk in the browser, which makes the
 * upload and the paid read cheaper and faster; a PDF goes as it is. When shrinking fails,
 * the original goes if it fits the server limit.
 */
export async function prepareReceiptUpload(
  chosen: File,
  shrink: (file: File) => Promise<File> = shrinkImage,
): Promise<{ file: File } | { error: string }> {
  const file = withReceiptType(chosen);
  if (file.size === 0) return { error: "Plik jest pusty." };
  if (file.type === "application/pdf") {
    return file.size <= receiptMaxBytes ? { file } : { error: `Plik jest za duży. Maksymalny rozmiar to ${maxMegabytes} MB.` };
  }
  try {
    const shrunk = await shrink(file);
    if (shrunk.size <= receiptMaxBytes) return { file: shrunk };
  } catch {
    // Unsupported format or no canvas: try the original below.
  }
  if (file.size <= receiptMaxBytes) return { file };
  return { error: `Nie udało się zmniejszyć zdjęcia, a ma ponad ${maxMegabytes} MB. Wybierz mniejsze zdjęcie.` };
}
