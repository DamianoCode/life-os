"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatMonth, formatMonthName } from "@/modules/budget/plan";
import { monthsOfYear, shiftMonth } from "@/modules/budget/summary";
import { StrokeIcon } from "../icons";
import { budgetMonthHref, type BudgetView } from "./budget-views";
import { ArrowIcon } from "./month-status";

/**
 * The month's name opens a list of the year's months. Our own list, because browsers draw `type="month"` each in its own
 * way: Safari on a computer and Firefox show a bare "2026-12" text field. Everything here is a link inside `<details>`, so
 * it also works without JavaScript, where another year opens as its own page.
 */
export function MonthPicker({ householdId, month, currentMonth, view }: {
  householdId: string;
  month: string;
  currentMonth: string;
  view: BudgetView;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  // A month of the listed year; the list may show another year than the page does.
  const [listed, setListed] = useState(month);
  const href = (target: string) => budgetMonthHref(householdId, target, view);

  function close(restoreFocus: boolean) {
    const picker = ref.current;
    if (!picker?.open) return;
    picker.open = false;
    if (restoreFocus) picker.querySelector("summary")?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !ref.current?.open) return;
      event.preventDefault();
      close(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const yearStep = (direction: "left" | "right") => {
    const target = shiftMonth(listed, direction === "left" ? -12 : 12);
    return (
      <Link className="month-nav-step" href={href(target)} prefetch={false}
        aria-label={`${direction === "left" ? "Poprzedni" : "Następny"} rok: ${target.slice(0, 4)}`}
        onNavigate={(event) => { event.preventDefault(); setListed(target); }}><ArrowIcon direction={direction} /></Link>
    );
  };

  return (
    <details ref={ref} className="month-picker"
      onToggle={(event) => { if (event.currentTarget.open) setListed(month); }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(false);
      }}>
      <summary>
        <span className="sr-only">Wybierz miesiąc, teraz: </span>{formatMonth(month)}
        <StrokeIcon size={16}><path d="m6 9 6 6 6-6" /></StrokeIcon>
      </summary>
      <div className="month-picker-panel">
        <div className="month-picker-year">
          {yearStep("left")}
          <p role="status">{listed.slice(0, 4)}</p>
          {yearStep("right")}
        </div>
        <ul>
          {monthsOfYear(listed).map((item) => (
            <li key={item}>
              <Link href={href(item)} prefetch={false} aria-label={formatMonth(item)} data-today={item === currentMonth || undefined}
                aria-current={item === month ? "page" : item === currentMonth ? "date" : undefined}
                onNavigate={() => close(true)}>{formatMonthName(item)}</Link>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
