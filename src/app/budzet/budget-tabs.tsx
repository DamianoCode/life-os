"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { budgetViews, type BudgetView } from "./budget-views";

const icons: Record<BudgetView | "add", ReactNode> = {
  przeglad: <path d="M4 13a8 8 0 1 1 16 0M12 13l3.5-3.5M4 17h16" />,
  wydatki: <path d="M6 3.5h12v17l-2.5-1.5-2 1.5-1.5-1.5-1.5 1.5-2-1.5L6 20.5zM9.5 8h5M9.5 11.5h5M9.5 15h3" />,
  cele: <path d="M8.5 3.5h7M8 6h8c.8 1.4 2.5 2.4 2.5 4.8V18c0 1.4-1.1 2.5-2.5 2.5H8A2.5 2.5 0 0 1 5.5 18v-7.2C5.5 8.4 7.2 7.4 8 6zM5.5 14h13" />,
  plan: <path d="M4.5 7h9M17.5 7h2M4.5 12h3M11.5 12h8M4.5 17h11M19.5 17h0M15.5 5v4M9.5 10v4M17.5 15v4" />,
  add: <path d="M12 5v14M5 12h14" />,
};

function Icon({ name }: { name: BudgetView | "add" }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  );
}

const labels: Record<BudgetView, string> = { przeglad: "Przegląd", wydatki: "Wydatki", cele: "Cele", plan: "Plan" };

/**
 * The budget shows one section at a time: a segmented control beside the title on wide screens, a bottom bar on phones.
 * The view lives in `?widok=`, so links, reloads and the month form keep it; links to an anchor in another section switch to it.
 */
function syncUrl(view: BudgetView) {
  const url = new URL(window.location.href);
  if ((url.searchParams.get("widok") ?? "przeglad") === view) return;
  if (view === "przeglad") url.searchParams.delete("widok");
  else url.searchParams.set("widok", view);
  window.history.replaceState(window.history.state, "", url);
}

export function BudgetTabs({ header, initialView, navigationKey, expenseCount, planWarning, hrefs, canAdd, children }: {
  /** Title and month switcher; the section switcher sits beside it on wide screens. */
  header: ReactNode;
  initialView: BudgetView;
  /** Changes on every navigation to another month or filter, so a hash in the new URL is revealed again. */
  navigationKey: string;
  expenseCount: number;
  planWarning: boolean;
  hrefs: Record<BudgetView, string>;
  canAdd: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(initialView);

  function apply(next: BudgetView) {
    // Set synchronously so a link to an anchor in this section scrolls to an element that is already visible.
    root.current?.setAttribute("data-view", next);
    setView(next);
    syncUrl(next);
  }

  // The router rewrites the address after a server action, so put the view back after every render.
  useEffect(() => syncUrl(view));

  function reveal(hash: string, scroll: boolean) {
    const target = hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    const panel = target?.closest<HTMLElement>("[data-tab]")?.dataset.tab as BudgetView | undefined;
    if (!target || !panel || !root.current?.contains(target) || panel === root.current.dataset.view) return;
    apply(panel);
    if (scroll) requestAnimationFrame(() => {
      target.scrollIntoView();
      if (target.hasAttribute("tabindex")) target.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const url = new URL(link.href);
      if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) reveal(url.hash, false);
    }
    // A server re-render after a save puts the server's view back into the month form, so stamp the current one on submit.
    function onSubmit(event: SubmitEvent) {
      const input = (event.target as HTMLFormElement | null)?.querySelector?.<HTMLInputElement>('input[name="widok"]');
      if (input && root.current?.dataset.view) input.value = root.current.dataset.view;
    }
    const onHashChange = () => reveal(window.location.hash, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  useEffect(() => {
    reveal(window.location.hash, true);
    // Month and filter links are built on the server without the view chosen here, so keep it in the new URL.
    if (root.current?.dataset.view) apply(root.current.dataset.view as BudgetView);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationKey]);

  function addExpense() {
    const entry = root.current?.querySelector<HTMLDetailsElement>(".month-status .expense-entry");
    if (!entry) return;
    entry.open = true;
    // Focus while opening so a later frame cannot steal focus from another field.
    entry.querySelector<HTMLInputElement>('input[name="amount"]')?.focus({ preventScroll: true });
  }

  return (
    <div ref={root} className="budget-views" data-view={view}>
      <div className="budget-header">
        {header}
      <nav className={canAdd ? "budget-tabbar" : "budget-tabbar budget-tabbar-no-add"} aria-label="Sekcje budżetu">
        {budgetViews.map((name, index) => (
          <Fragment key={name}>
            {index === 2 && canAdd && (
              <button type="button" className="budget-tabbar-add" onClick={addExpense} aria-label="Dodaj wydatek">
                <span><Icon name="add" /></span>
              </button>
            )}
            <a href={hrefs[name]} aria-current={view === name ? "page" : undefined} onClick={(event) => {
              // Modified clicks keep their browser meaning, e.g. opening the section in a new tab.
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              apply(name);
              window.scrollTo({ top: 0 });
            }}>
              <span className="budget-tabbar-icon">
                <Icon name={name} />
                {name === "wydatki" && expenseCount > 0 && <span className="budget-tabbar-count">{expenseCount}</span>}
                {name === "plan" && planWarning && <span className="budget-tabbar-dot" />}
              </span>
              <span>{labels[name]}{name === "plan" && planWarning && <span className="sr-only"> (planowany niedobór)</span>}</span>
            </a>
          </Fragment>
        ))}
      </nav>
      </div>
      {children}
    </div>
  );
}
