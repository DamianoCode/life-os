/**
 * The limits of a recipe's photo, in one place for the browser that makes it, the server that checks it and the database
 * (`recipe_photos`, migration 0039; changing a number here needs a migration). Photo, thumbnail and the rest of the recipe
 * together fit the 1 MB a Server Action accepts.
 */
export const photoLimits = {
  photo: { maxSide: 1200, maxBytes: 400 * 1024 },
  thumbnail: { maxSide: 320, maxBytes: 60 * 1024 },
  /** All photos and thumbnails of one household. */
  householdBytes: 200 * 1024 * 1024,
} as const;
