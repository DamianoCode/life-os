export const pantryLocations = ["lodowka", "zamrazarka", "szafka", "inne"] as const;
export type PantryLocation = (typeof pantryLocations)[number];
