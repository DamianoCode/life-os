"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { fitCount, innerSize, rowHeightIn, screens, sizedScreens, type FitRow, type Screen } from "@/modules/pulpit/fit";
import type { Size } from "@/modules/pulpit/grid";

export type CardSizes = { tablet: Size; wide: Size };
/** The size of the card around: known on the server, and changing while someone resizes it. */
export const CardSizesContext = createContext<CardSizes | null>(null);

type Counts = Record<Screen, number>;
const CountsContext = createContext<Counts | null>(null);

const screensWhere = (test: (screen: Screen) => boolean) => screens.filter(test).join(" ") || undefined;

/**
 * For `data-over` of the row at `index`: the screens on which it does not fit, hidden there by the styles. All rows are in
 * the page, because the server does not know the screen. Outside a card everything is shown.
 */
export function useRowsOver(): (index: number | undefined) => string | undefined {
  const counts = useContext(CountsContext);
  return (index) => counts && index !== undefined ? screensWhere((screen) => index >= counts[screen]) : undefined;
}

/** A list in a card, cut to what fits, with "i jeszcze N" for the rest. */
export function FitRows({ rows, total, chrome, phone, moreHref, children }: {
  rows: readonly FitRow[];
  /** All there is, also what was not sent. */
  total: number;
  /** Everything else in the card: heading, summary, form. */
  chrome: FitRow;
  /** How many rows a phone shows. */
  phone: number;
  moreHref?: string;
  children: ReactNode;
}) {
  const sizes = useContext(CardSizesContext);
  const counts = Object.fromEntries(screens.map((screen) => [screen, rows.length])) as Counts;
  counts.phone = Math.min(phone, rows.length);
  if (sizes) {
    for (const screen of sizedScreens) {
      const { width, height } = innerSize(screen, screen === "tablet" ? sizes.tablet : sizes.wide);
      counts[screen] = fitCount(rows.map((row) => rowHeightIn(width, row)), height - rowHeightIn(width, chrome), total);
    }
  }
  const left = [...new Set(screens.map((screen) => total - counts[screen]))].filter((count) => count > 0);
  return (
    <CountsContext value={counts}>
      {children}
      {left.map((count) => (
        <p key={count} className="expense-hint pulpit-more" data-over={screensWhere((screen) => total - counts[screen] !== count)}>
          {moreHref ? <Link href={moreHref}>i jeszcze {count}</Link> : <>i jeszcze {count}</>}
        </p>
      ))}
    </CountsContext>
  );
}

/** A row of `FitRows`, or a group that disappears together with its first row. */
export function FitItem({ index, as: Tag = "li", ...props }: ComponentProps<"li"> & { index: number; as?: "li" | "div" }) {
  const over = useRowsOver();
  return <Tag {...props as object} data-over={over(index)} />;
}
