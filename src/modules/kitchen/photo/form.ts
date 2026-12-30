import { photoFields } from "./form-fields";
import { cleanJpeg, JpegError } from "./jpeg";
import { photoLimits } from "./limits";

/** A checked photo, ready to be stored. Made only by `readPhoto`. */
export type RecipePhoto = { photo: Buffer; thumbnail: Buffer; width: number; height: number };
/** What a save does with the recipe's photo. */
export type PhotoChange = { kind: "keep" } | { kind: "remove" } | { kind: "set"; photo: RecipePhoto };

export const photoMessages = {
  invalid: "Nie udało się odczytać zdjęcia. Wybierz je jeszcze raz albo wybierz inne.",
  tooLarge: "Zdjęcie jest za duże. Wybierz inne.",
} as const;

export type PhotoResult<T> = { success: true; data: T } | { success: false; error: string };

async function readPart(value: FormDataEntryValue | null, { maxBytes, maxSide }: { maxBytes: number; maxSide: number }) {
  if (!(value instanceof File)) return photoMessages.invalid;
  if (value.size > maxBytes) return photoMessages.tooLarge;
  try {
    const clean = cleanJpeg(new Uint8Array(await value.arrayBuffer()));
    return Math.max(clean.width, clean.height) > maxSide ? photoMessages.tooLarge : clean;
  } catch (error) {
    if (error instanceof JpegError) return photoMessages.invalid;
    throw error;
  }
}

/**
 * The photo and its thumbnail from a form. The browser has made both small already, but a form can be sent without it, so
 * the type, the dimensions and the size are read from the bytes, and everything besides the picture is removed here.
 */
export async function readPhoto(form: FormData): Promise<PhotoResult<RecipePhoto>> {
  const photo = await readPart(form.get(photoFields.photo), photoLimits.photo);
  if (typeof photo === "string") return { success: false, error: photo };
  const thumbnail = await readPart(form.get(photoFields.thumbnail), photoLimits.thumbnail);
  if (typeof thumbnail === "string") return { success: false, error: thumbnail };
  return { success: true, data: { photo: photo.bytes, thumbnail: thumbnail.bytes, width: photo.width, height: photo.height } };
}

/** What the recipe form asks to do with the photo. */
export async function readPhotoChange(form: FormData): Promise<PhotoResult<PhotoChange>> {
  const change = form.get(photoFields.change);
  if (change === "remove") return { success: true, data: { kind: "remove" } };
  if (change !== "set") return { success: true, data: { kind: "keep" } };
  const read = await readPhoto(form);
  return read.success ? { success: true, data: { kind: "set", photo: read.data } } : read;
}
