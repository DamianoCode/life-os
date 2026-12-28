/**
 * Terms of recurring bills, computed from their versions; only paid and skipped terms are stored. Pure day math on ISO
 * days, no database, no React.
 *
 * A term is identified by its month. The months come from the calendar's recurrence engine, asked about the *first* day of
 * the bill's month, which every month has; the due day is then put into that month, or on its last day when the month is
 * shorter. So a bill due on the 31st is due on 28 February and 30 April, while the calendar's and tasks' own monthly rule
 * keeps skipping such months.
 */
import { occurrencesBetween, repeatLimits, type RepeatRule } from "../../calendar/recurrence";
import { lastDayOfMonth, type CategoryCode } from "../plan";

/** Amount and schedule from `fromMonth` until the next version. Months are "YYYY-MM". */
export type BillVersion = {
  fromMonth: string;
  firstMonth: string;
  intervalMonths: number;
  /** 1–31; 31 is the last day of every month. */
  dueDay: number;
  amountMinor: bigint;
  /** `amountMinor` is an estimate. */
  variable: boolean;
};

export type BillSettlement = {
  month: string;
  dueOn: string;
  settledOn: string;
} & ({ status: "skipped" } | {
  status: "paid"; expenseId: string; amountMinor: bigint; paidOn: string;
  /** `null`: from the shared pool or a goal. */
  payerName: string | null;
  /** Attached by hand to a purchase already in the budget. */
  linked: boolean;
});

export type Bill = {
  id: string;
  name: string;
  category: CategoryCode;
  /** Who usually pays: a member's id, or `null` for the shared pool. */
  payerId: string | null;
  note: string | null;
  createdOn: string;
  lastDay: string | null;
  revision: number;
  /** Ascending by `fromMonth`, never empty. */
  versions: BillVersion[];
  /** Ascending by month. */
  settlements: BillSettlement[];
};

/** One time the bill is due. `amountMinor` is what was paid, or what is expected. */
export type BillTerm = {
  month: string;
  dueOn: string;
  amountMinor: bigint;
  /** The amount is still an estimate. */
  estimated: boolean;
  settlement: BillSettlement | null;
};

const monthOf = (day: string) => day.slice(0, 7);

/** The due day in a month, moved to the month's last day when it is shorter. */
export function dueDayIn(month: string, dueDay: number): string {
  const last = lastDayOfMonth(month);
  const day = `${month}-${String(dueDay).padStart(2, "0")}`;
  return day < last ? day : last;
}

export function versionAt(bill: Pick<Bill, "versions">, month: string): BillVersion {
  return bill.versions.findLast(({ fromMonth }) => fromMonth <= month) ?? bill.versions[0];
}

/** Every term due from `from` to `to` that the schedule has: not before the bill was added, not after its last day. */
function scheduled(bill: Bill, from: string, to: string): { month: string; dueOn: string; version: BillVersion }[] {
  const first = from > bill.createdOn ? from : bill.createdOn;
  const last = [to, bill.lastDay ?? repeatLimits.lastDay].sort()[0];
  if (first > last) return [];
  return bill.versions.flatMap((version, index) => {
    const rule: RepeatRule = {
      frequency: "monthly", interval: version.intervalMonths, monthlyMode: "day", weekdays: null, until: null, count: null,
    };
    const next = bill.versions[index + 1]?.fromMonth;
    return occurrencesBetween(`${version.firstMonth}-01`, rule, `${monthOf(first)}-01`, last).map(monthOf)
      .filter((month) => next === undefined || month < next)
      .map((month) => ({ month, dueOn: dueDayIn(month, version.dueDay), version }))
      .filter(({ dueOn }) => dueOn >= first && dueOn <= last);
  });
}

/**
 * Terms due from `from` to `to`, ascending. A settled term keeps the day it had when it was settled, also when the
 * schedule has changed or the bill has ended since.
 */
export function billTerms(bill: Bill, from: string, to: string): BillTerm[] {
  const settled = new Set(bill.settlements.map(({ month }) => month));
  const open = scheduled(bill, from, to).filter(({ month }) => !settled.has(month))
    .map(({ month, dueOn, version }): BillTerm => ({
      month, dueOn, amountMinor: version.amountMinor, estimated: version.variable, settlement: null,
    }));
  const closed = bill.settlements.filter(({ dueOn }) => dueOn >= from && dueOn <= to).map((settlement) => settledTerm(bill, settlement));
  return [...open, ...closed].sort((left, right) => left.dueOn.localeCompare(right.dueOn));
}

function settledTerm(bill: Bill, settlement: BillSettlement): BillTerm {
  return {
    month: settlement.month, dueOn: settlement.dueOn, estimated: false, settlement,
    amountMinor: settlement.status === "paid" ? settlement.amountMinor : versionAt(bill, settlement.month).amountMinor,
  };
}

/** Terms nobody paid or skipped yet, due up to `to`; the overdue ones never drop out. */
export function openTerms(bill: Bill, to: string): BillTerm[] {
  return billTerms(bill, bill.createdOn, to).filter(({ settlement }) => settlement === null);
}

/** The next `count` open terms, overdue ones first. */
export function nextOpenTerms(bill: Bill, today: string, count: number): BillTerm[] {
  // The rarest bill comes back every 12 months, so this reaches past `count` terms that may already be paid ahead.
  const years = count + bill.settlements.filter(({ dueOn }) => dueOn >= today).length + 1;
  const farthest = [monthOf(today), ...bill.versions.map(({ firstMonth }) => firstMonth)].sort().at(-1)!;
  const to = `${Math.min(Number(farthest.slice(0, 4)) + years, 2100)}-12-31`;
  return openTerms(bill, to).slice(0, count);
}

/** An open term by its month, or `null` when the bill has none there (any more). */
export function openTermIn(bill: Bill, month: string): BillTerm | null {
  return billTerms(bill, `${month}-01`, lastDayOfMonth(month)).find((term) => term.month === month && term.settlement === null) ?? null;
}

/** The bill will not come back: it has ended and nothing is left to pay. */
export function isFinished(bill: Bill, today: string): boolean {
  return bill.lastDay !== null && nextOpenTerms(bill, today, 1).length === 0;
}

export type BillTermRow = { bill: Bill; term: BillTerm };

const byDue = (left: BillTermRow, right: BillTermRow) =>
  left.term.dueOn.localeCompare(right.term.dueOn) || left.bill.name.localeCompare(right.bill.name, "pl") || left.bill.id.localeCompare(right.bill.id);

/**
 * What the chosen month's list shows, by due day: every term of that month and, in the current month, also what is overdue
 * from earlier ones and what was settled today, so a row just paid stays where it was.
 */
export function monthRows(bills: readonly Bill[], month: string, today: string): BillTermRow[] {
  const current = month === monthOf(today);
  const end = lastDayOfMonth(month);
  return bills.flatMap((bill) => billTerms(bill, current ? "2000-01-01" : `${month}-01`, end)
    .filter((term) => monthOf(term.dueOn) === month || term.settlement === null || term.settlement.settledOn === today)
    .map((term) => ({ bill, term }))).sort(byDue);
}

/** What is still to be paid among `rows`: the sum, the part overdue from earlier months, and whether any amount is an estimate. */
export function leftToPay(rows: readonly BillTermRow[], month: string) {
  const open = rows.filter(({ term }) => term.settlement === null);
  const sum = (items: readonly BillTermRow[]) => items.reduce((total, { term }) => total + term.amountMinor, 0n);
  return {
    count: open.length,
    totalMinor: sum(open),
    earlierMinor: sum(open.filter(({ term }) => term.dueOn < `${month}-01`)),
    estimated: open.some(({ term }) => term.estimated),
  };
}

/** How much of each category's limit the month's bills take: what was paid, and what is expected for the rest. */
export function billsByCategory(bills: readonly Bill[], month: string): Partial<Record<CategoryCode, bigint>> {
  const totals: Partial<Record<CategoryCode, bigint>> = {};
  for (const bill of bills) {
    for (const term of billTerms(bill, `${month}-01`, lastDayOfMonth(month))) {
      if (term.settlement?.status !== "skipped") totals[bill.category] = (totals[bill.category] ?? 0n) + term.amountMinor;
    }
  }
  return totals;
}

export type PaidTerm = Extract<BillSettlement, { status: "paid" }> & {
  /** Against the term paid before it; `null` for the first one. */
  changeMinor: bigint | null;
};

/** Paid terms, newest first, each with its change against the one before. */
export function paidTerms(bill: Pick<Bill, "settlements">): PaidTerm[] {
  const paid = bill.settlements.filter((item) => item.status === "paid");
  return paid.map((item, index) => ({ ...item, changeMinor: index === 0 ? null : item.amountMinor - paid[index - 1].amountMinor })).reverse();
}

/** Terms due by `until`, split at today: what a reminder needs. */
export function dueTerms(bills: readonly Bill[], today: string, until: string): { overdue: BillTermRow[]; upcoming: BillTermRow[] } {
  const rows = bills.flatMap((bill) => openTerms(bill, until).map((term) => ({ bill, term }))).sort(byDue);
  return { overdue: rows.filter(({ term }) => term.dueOn < today), upcoming: rows.filter(({ term }) => term.dueOn >= today) };
}
