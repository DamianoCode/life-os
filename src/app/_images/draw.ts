/** Size after shrinking the longer side to `maxSide`; smaller images keep their size. */
export function scaledSize(width: number, height: number, maxSide: number) {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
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

function drawOnWhite(source: CanvasImageSource, width: number, height: number, smoothing: ImageSmoothingQuality = "low") {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas");
  // A transparent PNG would turn black in JPEG.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = smoothing;
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** The photo upright (EXIF orientation applied) on white, its longer side at most `maxSide`. */
export async function drawUpright(file: File, maxSide: number): Promise<HTMLCanvasElement> {
  const natural = await uprightSize(file);
  const { width, height } = scaledSize(natural.width, natural.height, maxSide);
  const bitmap = await decodeAt(file, width, height);
  try {
    return drawOnWhite(bitmap, width, height);
  } finally {
    // Freed before encoding, so the bitmap and the JPEG are not in memory together.
    bitmap.close();
  }
}

/** A smaller copy of what is already drawn, e.g. a thumbnail, without decoding the file again. */
export function shrinkCanvas(canvas: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const { width, height } = scaledSize(canvas.width, canvas.height, maxSide);
  return drawOnWhite(canvas, width, height, "high");
}

/**
 * At once, not with `toBlob`: Chromium encodes there only in the page's idle time, and on a slow phone that is busy in
 * every frame a photo then took 4–7 s instead of about 50 ms (measured on a computer, 2000×1500).
 */
export function encodeJpeg(canvas: HTMLCanvasElement, quality: number) {
  const [head, data] = canvas.toDataURL("image/jpeg", quality).split(",");
  // An empty or too large canvas gives "data:,", a browser without JPEG gives a PNG.
  if (head !== "data:image/jpeg;base64" || !data) throw new Error("JPEG encoding failed");
  return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
}
