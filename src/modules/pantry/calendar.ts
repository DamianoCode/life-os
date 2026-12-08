import { and, between, eq, gt } from "drizzle-orm";
import { pantryItems } from "../../db/pantry-schema";
import { validateCalendarRange } from "../calendar/range";
import type { CalendarItem } from "../calendar/types";
import { itemKey, tidy } from "../kitchen/merge";
import { asPantryUser, requirePantryMembership } from "./access";

export async function listPantryCalendarItems(
  userId: string, householdId: string, from: string, to: string,
): Promise<Extract<CalendarItem, { kind: "expiry" }>[]> {
  validateCalendarRange(from, to);
  const rows = await asPantryUser(userId, async (tx) => {
    await requirePantryMembership(tx, householdId);
    return tx.select({
      name: pantryItems.name, quantity: pantryItems.quantity, unit: pantryItems.unit, date: pantryItems.expiresOn,
    }).from(pantryItems).where(and(
      eq(pantryItems.householdId, householdId),
      between(pantryItems.expiresOn, from, to),
      gt(pantryItems.quantity, 0),
    )).orderBy(pantryItems.expiresOn, pantryItems.createdAt, pantryItems.id);
  });

  const href = `/zapasy?dom=${encodeURIComponent(householdId)}`;
  const items = new Map<string, Extract<CalendarItem, { kind: "expiry" }>>();
  for (const { name, quantity, unit, date } of rows) {
    if (date === null) continue;
    const id = `expiry:${date}:${encodeURIComponent(itemKey(name, unit))}`;
    const item = items.get(id);
    if (item) item.quantity = tidy(item.quantity + quantity);
    else items.set(id, { kind: "expiry", id, date, time: null, title: name, href, private: false, quantity, unit });
  }
  return [...items.values()];
}
