export const ingredientUnits = ["szt", "g", "kg", "ml", "l", "lyzka", "lyzeczka", "szklanka", "opak", "szczypta"] as const;
export type IngredientUnit = (typeof ingredientUnits)[number];
export const unitLabels: Record<IngredientUnit, string> = { szt: "szt.", g: "g", kg: "kg", ml: "ml", l: "l", lyzka: "łyżka", lyzeczka: "łyżeczka", szklanka: "szklanka", opak: "opak.", szczypta: "szczypta" };
export const aisleIds = ["warzywa-owoce", "pieczywo", "nabial", "mieso-ryby", "suche", "mrozonki", "napoje", "chemia", "inne"] as const;
export type AisleId = (typeof aisleIds)[number];
export const aisleLabels: Record<AisleId, string> = { "warzywa-owoce": "Warzywa i owoce", pieczywo: "Pieczywo", nabial: "Nabiał", "mieso-ryby": "Mięso i ryby", suche: "Produkty suche", mrozonki: "Mrożonki", napoje: "Napoje", chemia: "Chemia i dom", inne: "Inne" };
/** Quantity in the domain is number | null (null = "do smaku"/unspecified); DB numeric(10,3). */
