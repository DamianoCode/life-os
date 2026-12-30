export const photoSizes = ["duze", "male"] as const;
export type PhotoSize = (typeof photoSizes)[number];

/** Where a recipe's photo is read from. A new photo has a new id, so the address never shows an old one. */
export const recipePhotoHref = (photoId: string, size: PhotoSize) => `/przepisy/zdjecie/${photoId}/${size}`;
