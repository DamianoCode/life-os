import type { PackageColumns } from "@/modules/kitchen/amounts";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import type { PantryLocation } from "@/modules/pantry/vocabulary";

/** One stored batch as the page hands it to the client: plain values only. */
export type PantryRowData = PackageColumns & {
  id: string;
  name: string;
  quantity: number;
  unit: IngredientUnit | null;
  location: PantryLocation;
  expiresOn: string | null;
  revision: number;
  /** ISO timestamp; breaks ties in the first-expired-first-out order. */
  createdAt: string;
  /** ISO timestamp; tells which package size is the last one. */
  updatedAt: string;
};
