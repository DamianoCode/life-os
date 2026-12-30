import { receiptImageMaxSide, receiptImageQuality, receiptMaxBytes } from "../../modules/budget/receipt/limits";
import { drawUpright, encodeJpeg } from "../_images/draw";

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

/** Draws the photo upright (EXIF orientation applied) on white and encodes it as JPEG. */
export async function shrinkImage(file: File): Promise<File> {
  return new File([encodeJpeg(await drawUpright(file, receiptImageMaxSide), receiptImageQuality)], "paragon.jpg", { type: "image/jpeg" });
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
