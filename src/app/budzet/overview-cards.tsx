import { formatAmount, formatMonth } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { barShare, planBalanceLabel } from "@/modules/budget/summary";
import type { ExpenseTrendMonth } from "@/modules/budget/trend";
import type { BillTermRow } from "@/modules/budget/bills/schedule";
import { StrokeIcon } from "../icons";
import { Money } from "../money";
import { BillsTotal } from "./bills-view";
import { GoalJar } from "./savings-goals";

function More({ href, label }: { href: string; label: string }) {
  return (
    <a className="panel-more" href={href}>
      {label}<StrokeIcon size={16}><path d="m9 6 6 6-6 6" /></StrokeIcon>
    </a>
  );
}

/** The pool at a glance: what can be spent now, and how this month's contributions compare with the plan. */
export function PoolCard({ balance, reserved, monthContributions, plannedContributions, href = "#budget-pool-heading", showAvailable = true }: {
  balance: bigint;
  reserved: bigint;
  monthContributions: bigint;
  plannedContributions: bigint;
  href?: string;
  showAvailable?: boolean;
}) {
  return (
    <div className="panel side-card">
      <div className="panel-heading">
        <h2>Wspólna pula</h2>
        <More href={href} label="Szczegóły" />
      </div>
      {showAvailable && <p className="side-card-figure">{formatAmount(balance - reserved)}<span>na zakupy</span></p>}
      <dl className="side-card-rows">
        <div><dt>Saldo puli</dt><dd><Money amount={balance} /></dd></div>
        <div><dt>Odłożone na cele</dt><dd><Money amount={reserved} /></dd></div>
        <div>
          <dt>Wpłaty w miesiącu</dt>
          <dd><Money amount={monthContributions} />{plannedContributions > 0n && <small> z <Money amount={plannedContributions} /></small>}</dd>
        </div>
      </dl>
      {plannedContributions > 0n && (
        <div className="thin-bar" aria-hidden="true"><span style={{ width: `${barShare(monthContributions, plannedContributions)}%` }} /></div>
      )}
    </div>
  );
}

/** Contributions minus limits and savings; a deficit is the plan's one warning. */
export function PlanCard({ balance, hasPlan, planAction, href = "#budget-plan-heading" }: {
  balance: bigint; hasPlan: boolean; planAction: string; href?: string;
}) {
  const tone = !hasPlan ? "none" : balance < 0n ? "warn" : "ok";
  return (
    <a className={`panel side-card plan-card plan-card-${tone}`} href={href}>
      <span className="plan-card-label">{hasPlan ? planBalanceLabel(balance) : "Plan miesiąca"}</span>
      <strong>{hasPlan ? formatAmount(balance < 0n ? -balance : balance) : planAction}</strong>
      <span className="plan-card-hint">
        {!hasPlan ? "Ustal wpłaty i limity" : balance < 0n ? "Wpłaty nie pokrywają limitów i celów" : "Wpłaty pokrywają limity i cele"}
      </span>
      <StrokeIcon size={18}><path d="m9 6 6 6-6 6" /></StrokeIcon>
    </a>
  );
}

/** What of the month's bills is still to be paid, leading to "Opłaty". */
export function BillsCard({ rows, hasBills, month, today }: { rows: readonly BillTermRow[]; hasBills: boolean; month: string; today: string }) {
  return (
    <div className="panel side-card">
      <div className="panel-heading">
        <h2>Stałe opłaty</h2>
        <More href="#bills-heading" label={hasBills ? "Wszystkie" : "Dodaj opłatę"} />
      </div>
      {hasBills ? <BillsTotal rows={rows} month={month} today={today} />
        : <p className="expense-hint">Czynsz, prąd i subskrypcje z terminami, żeby o żadnej nie zapomnieć.</p>}
    </div>
  );
}

export function GoalsMini({ goals, href = "#savings-heading" }: { goals: SavingsGoal[]; href?: string }) {
  const saved = goals.reduce((total, goal) => total + goal.reservedMinor, 0n);
  const target = goals.reduce((total, goal) => total + goal.targetMinor, 0n);
  return (
    <div className="panel side-card">
      <div className="panel-heading">
        <h2>Cele</h2>
        <More href={href} label={goals.length ? "Wszystkie" : "Dodaj cel"} />
      </div>
      {goals.length === 0 ? <p className="expense-hint">Odkładajcie razem na wyjazd, sprzęt albo poduszkę finansową.</p> : (
        <>
          <p className="goals-mini-total"><strong>{formatAmount(saved)}</strong> z {formatAmount(target)}</p>
          <ul className="goals-mini">
            {goals.slice(0, 3).map((goal) => {
              const percent = goal.reservedMinor >= goal.targetMinor ? 100 : Number(goal.reservedMinor * 10_000n / goal.targetMinor) / 100;
              return (
                <li key={goal.id}>
                  <GoalJar id={`mini-${goal.id}`} percent={percent} />
                  <strong>{Math.floor(percent)}%</strong>
                  <span>{goal.title}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

const shortMonth = new Intl.DateTimeFormat("pl-PL", { month: "short", timeZone: "UTC" });

/** Six months of net spending as bars, with the chosen month highlighted. Exact amounts live in the Wydatki view. */
export function TrendMini({ months, month, href = "#expense-trend" }: {
  months: ExpenseTrendMonth[]; month: string; href?: string;
}) {
  const totals = months.map(({ month: key, categories }) => ({
    key, total: Object.values(categories).reduce((sum, value) => sum + value, 0n), empty: Object.keys(categories).length === 0,
  }));
  const max = totals.reduce((top, { total }) => total > top ? total : top, 0n);
  const average = totals.filter(({ empty }) => !empty);
  const mean = average.length ? average.reduce((sum, { total }) => sum + total, 0n) / BigInt(average.length) : 0n;
  return (
    <div className="panel side-card">
      <div className="panel-heading">
        <h2>Ostatnie 6 miesięcy</h2>
        <More href={href} label="Trend" />
      </div>
      <p className="expense-hint">Średnio {formatAmount(mean)} miesięcznie</p>
      <ol className="trend-mini" aria-label="Wydatki netto w ostatnich miesiącach">
        {totals.map(({ key, total, empty }) => (
          <li key={key} aria-current={key === month ? "true" : undefined}>
            <span className="trend-mini-bar" style={{ height: `${empty || total <= 0n ? 2 : Math.max(6, barShare(total, max))}%` }} />
            <span className="trend-mini-label" aria-hidden="true">{shortMonth.format(new Date(`${key}-01T00:00:00Z`)).replace(".", "")}</span>
            <span className="sr-only">{formatMonth(key)}: {empty ? "brak zapisów" : formatAmount(total)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
