import { recipePhotoHref } from "@/modules/kitchen/photo/href";
import { ModuleIcon, StrokeIcon } from "../icons";

/**
 * A dish's small picture next to its title, or a quiet tile with the pot when there is none. Decorative: the title beside
 * it says what it is. `size` is a class that sets the tile's side.
 */
export function RecipeThumb({ photoId, size = "md" }: { photoId: string | null; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`recipe-thumb recipe-thumb-${size}`} data-empty={photoId === null || undefined} aria-hidden="true">
      {photoId === null ? <ModuleIcon module="przepisy" size={size === "lg" ? 26 : 20} />
        // Not `next/image`: reading a photo needs the person's session, which its optimizer does not have.
        : <img src={recipePhotoHref(photoId, "male")} alt="" loading="lazy" decoding="async" draggable={false} />}
    </span>
  );
}

/** The same tile for "Bez przepisu…", so it lines up with the recipes around it: a pencil, as its name is written by hand. */
export function FreeDishThumb({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className={`recipe-thumb recipe-thumb-${size}`} data-empty="" aria-hidden="true">
      <StrokeIcon size={18}><path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" /></StrokeIcon>
    </span>
  );
}
