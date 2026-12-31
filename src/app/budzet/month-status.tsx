import type { ReactNode } from "react";
import { formatAmount, formatMonth } from "@/modules/budget/plan";
import { barShare, monthProgress } from "@/modules/budget/summary";

export function ArrowIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
      <path d={direction === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"}
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function days(count: number) {
  return count === 1 ? "1 dzień" : `${count} dni`;
}

function startDate(month: string) {
  return new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * The month at a glance: what is left to spend, and the bar against the limit with today marked. `compact` is the Pulpit's
 * card: the rest (`data-detail`) shows only when the card is tall enough, first the bar, then the sentence and the amounts.
 */
export function MonthStatus({ month, today, spent, limit, hasPlan, availableMinor, compact = false, children }: {
  month: string;
  today: string;
  spent: bigint;
  limit: bigint;
  hasPlan: boolean;
  availableMinor: bigint;
  compact?: boolean;
  children: ReactNode;
}) {
  const { phase, days: daysInMonth, daysLeft } = monthProgress(month, today);
  const remaining = limit - spent;
  const over = hasPlan && remaining < 0n;
  const tone = over ? "over" : "ok";

  let lead: ReactNode;
  let note: ReactNode = null;
  if (!hasPlan) {
    lead = <>Brak planu</>;
    if (phase !== "future") note = "Ustal limity kategorii i wpłaty, aby śledzić wykorzystanie limitu.";
  } else if (phase === "future") {
    lead = <>Plan na {formatMonth(month)}</>;
  } else if (over) {
    lead = <>Ponad limit o <strong>{formatAmount(-remaining)}</strong></>;
    note = phase === "current" ? `Do końca miesiąca: ${days(daysLeft)}.` : "Miesiąc zakończony z przekroczeniem limitu.";
  } else {
    lead = <>Do limitu miesiąca <strong>{formatAmount(remaining)}</strong></>;
    note = phase === "current"
      ? <>Do końca miesiąca: {days(daysLeft)} · ok. <span className="nowrap">{formatAmount(remaining / BigInt(daysLeft))}</span> dziennie</>
      : "Miesiąc zakończony w limicie.";
  }

  const elapsed = phase === "current" ? (daysInMonth - daysLeft + 1) / daysInMonth * 100 : null;

  return (
    <section className={`panel month-status month-status-${tone}${compact ? " month-status-compact" : ""}`} aria-label="Podsumowanie miesiąca">
      <p className="month-status-lead">{lead}</p>
      <p className="month-status-pool"><span>Dostępne we wspólnej puli</span><strong>{formatAmount(availableMinor)}</strong></p>
      {note && <p className="month-status-note" data-detail={compact ? "more" : undefined}>{note}</p>}
      {phase === "future" && <p className="month-status-note">Wydatki i wpłaty dodasz od {startDate(month)}.</p>}
      {hasPlan && (
        <div className="month-status-track" data-detail={compact ? "bar" : undefined}>
          <div className="month-status-bar category-bar" aria-hidden="true">
            {over
              ? <><span style={{ width: `${barShare(limit, spent)}%` }} /><span className="category-bar-over" /></>
              : <span style={{ width: `${barShare(spent, limit)}%` }} />}
          </div>
          {elapsed !== null && (
            <span className="month-status-today" style={{ left: `${elapsed}%` }} aria-hidden="true"><span>dziś</span></span>
          )}
        </div>
      )}
      <dl className="month-status-scale" data-detail={compact && hasPlan ? "more" : undefined}>
        <div><dt>Wydatki netto</dt><dd>{formatAmount(spent)}</dd></div>
        {hasPlan && <div><dt>Limit miesiąca</dt><dd>{formatAmount(limit)}</dd></div>}
      </dl>
      <div className="month-status-actions">{children}</div>
    </section>
  );
}
