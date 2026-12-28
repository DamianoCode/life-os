import { describe, expect, it } from "vitest";
import { changeLabel, rhythmLabel } from "../../src/app/budzet/bill-text";
import { parseBillChange, parseNewBill, parsePayment, parsePaymentSource } from "../../src/modules/budget/bills/input";
import {
  billsByCategory, billTerms, dueDayIn, dueTerms, isFinished, leftToPay, monthRows, nextOpenTerms, openTermIn, openTerms, paidTerms,
  type Bill, type BillSettlement, type BillVersion,
} from "../../src/modules/budget/bills/schedule";
import { occurrencesBetween } from "../../src/modules/calendar/recurrence";

const version = (change: Partial<BillVersion> = {}): BillVersion =>
  ({ fromMonth: "2026-01", firstMonth: "2026-01", intervalMonths: 1, dueDay: 10, amountMinor: 120_000n, variable: false, ...change });
const bill = (change: Partial<Bill> = {}): Bill => ({
  id: "a", name: "Czynsz", category: "housing", payerId: null, note: null, createdOn: "2026-01-01", lastDay: null, revision: 1,
  versions: [version()], settlements: [], ...change,
});
const paid = (month: string, amountMinor: bigint, day = 10, settledOn = `${month}-10`): BillSettlement => ({
  month, dueOn: `${month}-${day}`, settledOn, status: "paid", expenseId: month, amountMinor, paidOn: settledOn, payerName: null, linked: false,
});
const days = (item: Bill, from: string, to: string) => billTerms(item, from, to).map(({ dueOn }) => dueOn);

describe("terms of a bill", () => {
  it("put the 31st on the last day of a shorter month and lose no month", () => {
    const rent = bill({ versions: [version({ dueDay: 31 })] });
    expect(days(rent, "2026-01-01", "2026-06-30"))
      .toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"]);
    expect(days(bill({ versions: [version({ dueDay: 30 })] }), "2028-01-01", "2028-03-31")).toEqual(["2028-01-30", "2028-02-29", "2028-03-30"]);
    expect(dueDayIn("2027-02", 29)).toBe("2027-02-28");
  });

  it("leave the calendar's own monthly rule as it was: it skips months without the 31st", () => {
    expect(occurrencesBetween("2026-01-31", {
      frequency: "monthly", interval: 1, monthlyMode: "day", weekdays: null, until: null, count: null,
    }, "2026-01-01", "2026-05-31")).toEqual(["2026-01-31", "2026-03-31", "2026-05-31"]);
  });

  it.each([
    [2, ["2026-01-10", "2026-03-10", "2026-05-10"]],
    [3, ["2026-01-10", "2026-04-10"]],
    [12, ["2026-01-10"]],
  ])("come back every %i months", (intervalMonths, expected) => {
    expect(days(bill({ versions: [version({ intervalMonths })] }), "2026-01-01", "2026-06-30")).toEqual(expected);
  });

  it("come back every year on 29 February, or the 28th", () => {
    const yearly = bill({ createdOn: "2024-01-01", versions: [version({ fromMonth: "2024-02", firstMonth: "2024-02", intervalMonths: 12, dueDay: 29 })] });
    expect(days(yearly, "2024-01-01", "2028-12-31")).toEqual(["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
  });

  it("start on the day the bill was added, whatever its first term says", () => {
    const old = bill({ createdOn: "2026-03-11", versions: [version({ fromMonth: "2025-06", firstMonth: "2025-06" })] });
    expect(days(old, "2025-01-01", "2026-05-31")).toEqual(["2026-04-10", "2026-05-10"]);
    expect(days({ ...old, createdOn: "2026-03-10" }, "2025-01-01", "2026-03-31")).toEqual(["2026-03-10"]);
  });

  it("stop after the last day, and what was unpaid before it stays", () => {
    const ended = bill({ lastDay: "2026-03-09" });
    expect(openTerms(ended, "2030-01-01").map(({ dueOn }) => dueOn)).toEqual(["2026-01-10", "2026-02-10"]);
    expect(isFinished(ended, "2026-06-01")).toBe(false);
    expect(isFinished({ ...ended, settlements: [paid("2026-01", 1n), paid("2026-02", 1n)] }, "2026-06-01")).toBe(true);
    expect(isFinished(bill(), "2026-06-01")).toBe(false);
  });

  it("follow a change from its month on, and keep settled terms on their old day", () => {
    const changed = bill({
      versions: [version(), version({ fromMonth: "2026-03", firstMonth: "2026-04", dueDay: 20, amountMinor: 130_000n })],
      settlements: [paid("2026-01", 120_000n), paid("2026-04", 120_000n)],
    });
    expect(billTerms(changed, "2026-01-01", "2026-05-31").map(({ dueOn, amountMinor }) => [dueOn, amountMinor])).toEqual([
      ["2026-01-10", 120_000n], ["2026-02-10", 120_000n], ["2026-04-10", 120_000n], ["2026-05-20", 130_000n],
    ]);
    expect(openTermIn(changed, "2026-04")).toBeNull();
    expect(openTermIn(changed, "2026-03")).toBeNull();
    expect(openTermIn(changed, "2026-02")?.dueOn).toBe("2026-02-10");
  });

  it("list the next open terms past the ones paid ahead", () => {
    const ahead = bill({ versions: [version({ intervalMonths: 12 })], settlements: [paid("2027-01", 1n), paid("2028-01", 1n)] });
    expect(nextOpenTerms(ahead, "2026-06-01", 3).map(({ dueOn }) => dueOn)).toEqual(["2026-01-10", "2029-01-10", "2030-01-10"]);
  });
});

describe("the month's list", () => {
  const today = "2026-03-15";
  const power = bill({
    id: "b", name: "Prąd", category: "bills", versions: [version({ dueDay: 20, amountMinor: 20_000n, variable: true })],
    settlements: [paid("2026-01", 18_000n, 20), { month: "2026-02", dueOn: "2026-02-20", settledOn: "2026-02-20", status: "skipped" }],
  });
  const rent = bill({ settlements: [paid("2026-01", 120_000n)] });

  it("holds the month's terms, everything overdue and what was settled today", () => {
    const rows = monthRows([rent, power], "2026-03", today);
    expect(rows.map(({ bill: { name }, term }) => [name, term.dueOn])).toEqual([["Czynsz", "2026-02-10"], ["Czynsz", "2026-03-10"], ["Prąd", "2026-03-20"]]);
    expect(leftToPay(rows, "2026-03")).toEqual({ count: 3, totalMinor: 260_000n, earlierMinor: 120_000n, estimated: true });
    const justPaid = { ...rent, settlements: [...rent.settlements, paid("2026-02", 120_000n, 10, today)] };
    expect(monthRows([justPaid], "2026-03", today).map(({ term }) => [term.dueOn, term.settlement?.status])).toEqual([["2026-02-10", "paid"], ["2026-03-10", undefined]]);
    expect(monthRows([justPaid], "2026-03", "2026-03-16").map(({ term }) => term.dueOn)).toEqual(["2026-03-10"]);
  });

  it("of another month holds only that month", () => {
    expect(monthRows([rent, power], "2026-02", today).map(({ term }) => term.dueOn)).toEqual(["2026-02-10", "2026-02-20"]);
    expect(monthRows([rent], "2026-04", today).map(({ term }) => term.dueOn)).toEqual(["2026-04-10"]);
  });

  it("adds up what each category's limit has to cover, without skipped terms", () => {
    expect(billsByCategory([rent, power], "2026-01")).toEqual({ housing: 120_000n, bills: 18_000n });
    expect(billsByCategory([rent, power], "2026-02")).toEqual({ housing: 120_000n });
  });

  it("splits due terms for reminders", () => {
    const { overdue, upcoming } = dueTerms([rent, power], today, "2026-03-22");
    expect(overdue.map(({ term }) => term.dueOn)).toEqual(["2026-02-10", "2026-03-10"]);
    expect(upcoming.map(({ term }) => term.dueOn)).toEqual(["2026-03-20"]);
  });
});

describe("words", () => {
  it("compare each payment with the one before it", () => {
    const history = paidTerms(bill({ settlements: [paid("2026-01", 10_000n), paid("2026-02", 11_200n), paid("2026-03", 11_200n), paid("2026-04", 11_000n)] }));
    expect(history.map(({ changeMinor }) => changeLabel(changeMinor)?.replace(/\s/g, " "))).toEqual([
      "o 2,00 zł mniej niż poprzednio", "tyle samo co poprzednio", "o 12,00 zł więcej niż poprzednio", undefined,
    ]);
  });

  it.each([
    [{}, "co miesiąc 10."],
    [{ intervalMonths: 3, dueDay: 31 }, "co kwartał, ostatniego dnia miesiąca"],
    [{ intervalMonths: 12, firstMonth: "2026-02", dueDay: 29 }, "co rok 29 lutego"],
  ])("say the rhythm %#", (change, expected) => expect(rhythmLabel(version(change))).toBe(expected));
});

describe("bill forms", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  };
  const valid = { name: " Czynsz ", amount: "1200,50", category: "housing", payer: "member:u1", first: "2026-02-28", interval: "1", lastDay: "", note: "Klient 12\r\n" };

  it("read a new bill", () => {
    expect(parseNewBill(form(valid))).toEqual({
      ok: true, details: { name: "Czynsz", category: "housing", payerId: "u1", note: "Klient 12", lastDay: null },
      schedule: { amountMinor: 120_050n, variable: false, intervalMonths: 1, firstMonth: "2026-02", dueDay: 28 },
    });
    expect(parseNewBill(form({ ...valid, payer: "pool", variable: "yes", monthEnd: "on" }))).toMatchObject({
      details: { payerId: null }, schedule: { variable: true, dueDay: 31 },
    });
  });

  it("name every wrong field at once", () => {
    const result = parseNewBill(form({ name: " ", amount: "0", category: "x", payer: "goal:1", first: "2026-02-30", interval: "5", lastDay: "x", note: "x".repeat(501) }));
    expect(result.ok ? [] : Object.keys(result.fieldErrors).sort()).toEqual(["amount", "category", "first", "interval", "lastDay", "name", "note", "payer"]);
    const notLast = parseNewBill(form({ ...valid, first: "2026-02-27", monthEnd: "on" }));
    expect(notLast.ok ? null : notLast.fieldErrors.first).toMatch(/ostatni dzień/);
  });

  it("read a change, with or without a new day, and of a bill with nothing left to change", () => {
    const { first: _, ...rest } = valid;
    expect(parseBillChange(form({ ...rest, first: "", fromMonth: "2026-04" }))).toMatchObject({ ok: true, change: { fromMonth: "2026-04", first: null } });
    expect(parseBillChange(form({ ...valid, fromMonth: "2026-02" }))).toMatchObject({ change: { first: { month: "2026-02", dueDay: 28 } } });
    expect(parseBillChange(form({ name: "Czynsz", category: "housing", payer: "pool" }))).toMatchObject({ ok: true, change: null });
  });

  it("read a payment, never from the future", () => {
    expect(parsePayment(form({ amount: "12", expenseDate: "2026-03-01", payer: "pool" }), "2026-03-01"))
      .toEqual({ ok: true, payment: { amountMinor: 1200n, expenseDate: "2026-03-01", source: "pool" } });
    const late = parsePayment(form({ amount: "", expenseDate: "2026-03-02", payer: "" }), "2026-03-01");
    expect(late.ok ? [] : Object.keys(late.fieldErrors).sort()).toEqual(["amount", "expenseDate", "payer"]);
  });

  it.each([null, "", "member:", "goal:1", "x:1", "poolx"])("refuse the source %j", (value) => expect(parsePaymentSource(value)).toBeNull());
});
