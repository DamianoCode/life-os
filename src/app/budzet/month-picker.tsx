"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The month reads as text and opens the browser's month picker on click. "Pokaż" appears only once another month
 * is picked (and always without JavaScript), so the header carries no idle submit button.
 */
export function MonthPicker({ month }: { month: string }) {
  const [enhanced, setEnhanced] = useState(false);
  const [value, setValue] = useState(month);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setEnhanced(true), []);
  const dirty = value !== month;
  return (
    <>
      <label><span className="sr-only">Miesiąc</span>
        <input ref={input} type="month" name="miesiac" defaultValue={month} required
          onChange={(event) => setValue(event.target.value)}
          onClick={() => { try { input.current?.showPicker(); } catch { /* picker unavailable; typing still works */ } }} />
      </label>
      {(!enhanced || dirty) && <button className="quiet month-nav-submit">Pokaż<span className="sr-only"> miesiąc</span></button>}
    </>
  );
}
