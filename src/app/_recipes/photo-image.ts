import { photoFields } from "../../modules/kitchen/photo/form-fields";
import { photoLimits } from "../../modules/kitchen/photo/limits";
import { drawUpright, encodeJpeg, shrinkCanvas } from "../_images/draw";

/** The formats every browser reads. An iPhone turns a HEIC photo from the gallery into JPEG for this list by itself. */
export const photoAccept = "image/jpeg,image/png,image/webp";

export type PreparedPhoto = { photo: File; thumbnail: File; width: number; height: number };

/**
 * Qualities to try, best first, each with the size it is accepted at: first the usual size, then anything within the limit.
 * The first ones were chosen by comparing files at the sizes the app shows, on a phone with three pixels per point: above
 * them a file grows by a third and looks the same (docs/rozwoj.md, "Zdjęcia przepisów").
 */
type Step = { quality: number; upTo: number };
const usualBytes = 180 * 1024;
export const photoSteps: readonly Step[] = [
  { quality: 0.74, upTo: usualBytes }, { quality: 0.66, upTo: usualBytes }, { quality: 0.56, upTo: photoLimits.photo.maxBytes },
  { quality: 0.4, upTo: photoLimits.photo.maxBytes }, { quality: 0.2, upTo: photoLimits.photo.maxBytes },
];
export const thumbnailSteps: readonly Step[] = [0.7, 0.5, 0.3, 0.2].map((quality) => ({ quality, upTo: photoLimits.thumbnail.maxBytes }));

/** The first JPEG small enough for its step. Throws when even the last one is too large. */
export function encodeWithin<Bytes extends { length: number }>(encode: (quality: number) => Bytes, steps: readonly Step[]): Bytes {
  for (const { quality, upTo } of steps) {
    const bytes = encode(quality);
    if (bytes.length <= upTo) return bytes;
  }
  throw new Error("Photo too detailed");
}

/** The chosen file as the two JPEGs a recipe keeps, upright and without the camera's data. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const canvas = await drawUpright(file, photoLimits.photo.maxSide);
  const small = shrinkCanvas(canvas, photoLimits.thumbnail.maxSide);
  const jpeg = (source: HTMLCanvasElement, steps: readonly Step[], name: string) =>
    new File([encodeWithin((quality) => encodeJpeg(source, quality), steps)], name, { type: "image/jpeg" });
  return {
    photo: jpeg(canvas, photoSteps, "zdjecie.jpg"), thumbnail: jpeg(small, thumbnailSteps, "miniatura.jpg"),
    width: canvas.width, height: canvas.height,
  };
}

export const photoFailure = "Nie udało się otworzyć tego pliku jako zdjęcia. Wybierz zdjęcie JPG, PNG albo WebP.";

export function setPhotoFields(form: FormData, { photo, thumbnail }: PreparedPhoto) {
  form.set(photoFields.change, "set");
  form.set(photoFields.photo, photo);
  form.set(photoFields.thumbnail, thumbnail);
}
