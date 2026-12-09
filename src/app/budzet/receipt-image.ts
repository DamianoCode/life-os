import { receiptImageMaxSide, receiptImageQuality, receiptMaxBytes } from "../../modules/budget/receipt/limits";

/** Size after shrinking the longer side to `maxSide`; smaller images keep their size. */
export function scaledSize(width: number, height: number, maxSide = receiptImageMaxSide) {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const maxMegabytes = receiptMaxBytes / 1024 / 1024;

/** Draws the photo upright (EXIF orientation applied) on white and encodes it as JPEG. */
async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D canvas");
    // A transparent PNG would turn black in JPEG.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", receiptImageQuality));
    if (!blob) throw new Error("JPEG encoding failed");
    return new File([blob], "paragon.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

/**
 * Prepares the chosen file for upload. A photo is shrunk in the browser, which makes the
 * upload and the paid read cheaper and faster; a PDF goes as it is. When shrinking fails,
 * the original goes if it fits the server limit.
 */
export async function prepareReceiptUpload(file: File): Promise<{ file: File } | { error: string }> {
  if (file.size === 0) return { error: "Plik jest pusty." };
  if (file.type === "application/pdf") {
    return file.size <= receiptMaxBytes ? { file } : { error: `Plik jest za duży. Maksymalny rozmiar to ${maxMegabytes} MB.` };
  }
  try {
    const shrunk = await shrinkImage(file);
    if (shrunk.size <= receiptMaxBytes) return { file: shrunk };
  } catch {
    // Unsupported format or no canvas: try the original below.
  }
  if (file.size <= receiptMaxBytes) return { file };
  return { error: `Nie udało się zmniejszyć zdjęcia, a ma ponad ${maxMegabytes} MB. Wybierz mniejsze zdjęcie.` };
}
