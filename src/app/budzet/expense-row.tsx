"use client";

import { useState, type ReactNode } from "react";

// Open rows survive the re-render after a refund or cancellation, so the saved message stays in view.
const openRows = new Set<string>();

export function ExpenseRow({ id, summary, children }: { id: string; summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => openRows.has(id));
  return (
    <details className="expense-row" open={open} onToggle={(event) => {
      const next = event.currentTarget.open;
      if (next) openRows.add(id);
      else openRows.delete(id);
      setOpen(next);
    }}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
