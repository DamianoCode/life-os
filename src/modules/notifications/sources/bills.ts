import { asUser } from "../../../db/database";
import { recurringBills } from "../../../db/bill-schema";
import { addDays } from "../../../lib/iso-day";
import { todayInWarsaw, warsawInstant } from "../../../lib/warsaw-date";
import { BudgetAccessError } from "../../budget/access";
import type { BillTermRow } from "../../budget/bills/schedule";
import { listDueBills } from "../../budget/bills/service";
import { listHouseholdPeople } from "../../tasks/service";
import type { Message } from "../message";
import { afterQuiet } from "../quiet";
import type { NoticeSource } from "./source";

/** An open term, without its amount: a notification can be seen on a locked screen. */
export type BillNotice = { billId: string; householdId: string; name: string; month: string; dueOn: string };

/**
 * Open terms (overdue ones too) up to `until`, from every household of the person, that are theirs to mind: bills they usually
 * pay, and those of the shared pool or of someone who is no longer a member. Paid, skipped and ended ones are not open.
 */
export async function listMyBills(userId: string, today: string, until: string): Promise<BillNotice[]> {
  // RLS shows bills of the person's own households only.
  const households = await asUser(userId, (tx) => tx.selectDistinct({ id: recurringBills.householdId }).from(recurringBills), { accessMode: "read only" });
  const days = (Date.parse(until) - Date.parse(today)) / 86_400_000;
  const terms = await Promise.all(households.map(async ({ id: householdId }): Promise<BillNotice[]> => {
    try {
      const [{ overdue, upcoming }, people] = await Promise.all([
        listDueBills(userId, householdId, days, today), listHouseholdPeople(userId, householdId),
      ]);
      const mine = ({ bill }: BillTermRow) => bill.payerId === null || bill.payerId === userId || !people.some(({ userId: id }) => id === bill.payerId);
      return [...overdue, ...upcoming].filter(mine)
        .map(({ bill, term }) => ({ billId: bill.id, householdId, name: bill.name, month: term.month, dueOn: term.dueOn }));
    } catch (error) {
      // No longer a member since the line above.
      if (error instanceof BudgetAccessError) return [];
      throw error;
    }
  }));
  return terms.flat().sort((left, right) => left.dueOn.localeCompare(right.dueOn) || left.name.localeCompare(right.name, "pl"));
}

/** "Opłaty" of the month in Budżet, at the bill when there is only one. */
function billsPath([first, ...others]: readonly BillNotice[]): string {
  const params = new URLSearchParams({ dom: first.householdId, miesiac: first.dueOn.slice(0, 7), widok: "oplaty" });
  return `/budzet?${params}${others.length === 0 ? `#oplata-${first.billId}-${first.month}` : ""}`;
}

export function billsMessage(bills: readonly BillNotice[], today: string): Message | null {
  if (bills.length === 0) return null;
  const day = bills[0].dueOn === today ? "Dziś" : "Jutro";
  return {
    title: bills.length === 1 ? `${day} termin opłaty` : `${day} termin opłat (${bills.length})`,
    body: bills.map(({ name }) => name).join("\n"), path: billsPath(bills),
  };
}

/** In the evening, when there is still time to pay. Missed, it helps until noon of the day itself. */
const remindAt = "18:00";
const uselessFrom = "12:00";

/** The day before a term, one notification for everything due that day. Nobody set its hour, so the quiet hours hold it. */
export const billReminders: NoticeSource = {
  kind: "bill",
  timed: false,
  async find({ userId, now, settings }) {
    const today = todayInWarsaw(now);
    const dueDays = [today, addDays(today, 1)].map((dueOn) => ({
      dueOn, due: afterQuiet(warsawInstant(addDays(dueOn, -1), remindAt), settings.quiet), expires: warsawInstant(dueOn, uselessFrom),
    })).filter(({ due, expires }) => due <= now && now <= expires);
    if (dueDays.length === 0) return [];
    const bills = await listMyBills(userId, today, addDays(today, 1));
    return dueDays.flatMap(({ dueOn, due, expires }) => {
      const those = bills.filter((bill) => bill.dueOn === dueOn);
      return those.length === 0 ? [] : [{ key: `bill:${dueOn}`, due, expires, message: () => billsMessage(those, today) }];
    });
  },
};
