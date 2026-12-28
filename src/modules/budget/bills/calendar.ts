import { validateCalendarRange } from "../../calendar/range";
import type { CalendarItem } from "../../calendar/types";
import { billTerms } from "./schedule";
import { listBills } from "./service";

/** Terms of recurring bills in the range: paid ones stay as paid, skipped ones are left out. */
export async function listBillCalendarItems(
  userId: string, householdId: string, from: string, to: string,
): Promise<Extract<CalendarItem, { kind: "bill" }>[]> {
  validateCalendarRange(from, to);
  const dom = encodeURIComponent(householdId);
  return (await listBills(userId, householdId)).flatMap((bill) => billTerms(bill, from, to)
    .filter(({ settlement }) => settlement?.status !== "skipped")
    .map((term) => ({
      kind: "bill" as const, id: `${bill.id}:${term.month}`, date: term.dueOn, time: null, title: bill.name, private: false,
      href: `/budzet?dom=${dom}&miesiac=${term.dueOn.slice(0, 7)}&widok=oplaty#oplata-${bill.id}-${term.month}`,
      amountMinor: String(term.amountMinor), estimated: term.estimated, paid: term.settlement !== null,
    })));
}
