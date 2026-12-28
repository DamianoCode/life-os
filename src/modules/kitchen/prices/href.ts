export const pricesHref = (householdId?: string) => householdId ? `/zakupy/ceny?dom=${encodeURIComponent(householdId)}` : "/zakupy/ceny";
