export const pantryLocations = ["lodowka", "zamrazarka", "szafka", "inne"] as const;
/** What one package may hold ("po 500 g", "po 10 szt."). */
export const packageUnits = ["g", "kg", "ml", "l", "szt"] as const;
export type PackageUnit = (typeof packageUnits)[number];
export type PantryLocation = (typeof pantryLocations)[number];
