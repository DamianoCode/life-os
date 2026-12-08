import { guessAisle } from "../kitchen/aisles";
import type { PantryLocation } from "./vocabulary";

/** Where a product usually lives, derived from its shopping aisle. */
export function guessLocation(name: string): PantryLocation {
  const aisle = guessAisle(name);
  if (aisle === "mrozonki") return "zamrazarka";
  if (aisle === "nabial" || aisle === "mieso-ryby") return "lodowka";
  return "szafka";
}
