"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { foundParam } from "@/modules/search/types";

/**
 * From a search result (`?wynik=<DOM id>`): unfolds whatever hides the thing found, brings it to the middle, moves focus
 * to it and marks it for a moment, then takes the parameter out of the address. In the frame of every page, so a screen
 * only has to give its rows ids. Without JavaScript the `#` in the same address scrolls to it.
 */
export function RevealFound() {
  const id = useSearchParams().get(foundParam);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    setMissing(false);
    // After the page's own first scroll and its switched section.
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id);
      const url = new URL(window.location.href);
      url.searchParams.delete(foundParam);
      if (url.hash === `#${id}`) url.hash = "";
      window.history.replaceState(null, "", url);
      if (!target) return setMissing(true);
      const row = target.closest<HTMLElement>("li") ?? target;
      for (let hiding = row.parentElement?.closest("details"); hiding; hiding = hiding.parentElement?.closest("details")) hiding.open = true;
      const own = row.querySelector<HTMLDetailsElement>(":scope > details");
      if (own) own.open = true;
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
      row.dataset.found = "";
      row.addEventListener("blur", () => { delete row.dataset.found; }, { once: true });
      window.setTimeout(() => { delete row.dataset.found; }, 4_000);
    });
    return () => cancelAnimationFrame(frame);
  }, [id]);

  return missing ? (
    <p className="found-missing" role="status">
      Tej rzeczy już tu nie ma. <button type="button" className="quiet" onClick={() => setMissing(false)}>Zamknij</button>
    </p>
  ) : null;
}
