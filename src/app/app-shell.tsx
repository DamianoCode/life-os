import Link from "next/link";
import type { ReactNode } from "react";
import { LogOutButton } from "./forms";
import { ModuleIcon, StrokeIcon, type ModuleId } from "./icons";

type Household = { id: string; name: string };

const modules: { id: ModuleId; label: string; href: (household?: Household) => string }[] = [
  { id: "pulpit", label: "Pulpit", href: (household) => household ? `/?dom=${encodeURIComponent(household.id)}` : "/" },
  { id: "kalendarz", label: "Kalendarz", href: (household) => household ? `/kalendarz?dom=${encodeURIComponent(household.id)}` : "/kalendarz" },
  { id: "zadania", label: "Zadania", href: (household) => household ? `/zadania?dom=${encodeURIComponent(household.id)}` : "/zadania" },
  { id: "budzet", label: "Budżet", href: (household) => household ? `/budzet?dom=${encodeURIComponent(household.id)}` : "/budzet" },
  { id: "przepisy", label: "Przepisy", href: (household) => household ? `/przepisy?dom=${encodeURIComponent(household.id)}` : "/przepisy" },
  { id: "jadlospis", label: "Jadłospis", href: (household) => household ? `/jadlospis?dom=${encodeURIComponent(household.id)}` : "/jadlospis" },
  { id: "zakupy", label: "Zakupy", href: (household) => household ? `/zakupy?dom=${encodeURIComponent(household.id)}` : "/zakupy" },
  { id: "zapasy", label: "Zapasy", href: (household) => household ? `/zapasy?dom=${encodeURIComponent(household.id)}` : "/zapasy" },
];

function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path d="M8 15.5 16 9l8 6.5" fill="none" stroke="var(--brand-mark-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 22h3l2-4 3 7 2.5-5H23" fill="none" stroke="var(--brand-mark-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The frame shared by every module: a green sidebar on wide screens, a compact top bar on narrow ones.
 */
export function AppShell({ module, userName, households, household, householdHref, children }: {
  /** Highlighted module; screens outside the modules (e.g. household settings) leave it out. */
  module?: ModuleId;
  userName: string;
  households: Household[];
  household?: Household;
  /** Where the household switcher sends each household, keeping the current module. */
  householdHref: (household: Household) => string;
  children: ReactNode;
}) {
  const nav = (
    <ul className="shell-modules">
      {modules.map(({ id, label, href }) => (
        <li key={id}>
          <Link href={href(household)} aria-current={module === id ? "page" : undefined}>
            <ModuleIcon module={id} /><span>{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
  const settingsHref = household ? `/gospodarstwo?dom=${encodeURIComponent(household.id)}` : "/gospodarstwo";
  const switcher = households.length === 0 ? (
    <Link className="shell-household-create" href="/gospodarstwo">
      <span className="shell-household-avatar" aria-hidden="true"><StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon></span>
      <span className="shell-household-name"><small>Dziel zadania i budżet</small>Utwórz gospodarstwo</span>
    </Link>
  ) : (
    <details className="shell-household">
      <summary>
        <span className="shell-household-avatar" aria-hidden="true">{(household?.name ?? "P").charAt(0).toUpperCase()}</span>
        <span className="shell-household-name"><small>Gospodarstwo</small>{household?.name ?? "Tylko prywatne"}</span>
        <StrokeIcon size={16}><path d="m7 10 5 5 5-5" /></StrokeIcon>
      </summary>
      <ul>
        {households.map((item) => (
          <li key={item.id}>
            <Link href={householdHref(item)} aria-current={household?.id === item.id ? "true" : undefined}>{item.name}</Link>
          </li>
        ))}
      </ul>
      <ul className="shell-household-actions">
        <li><Link href={settingsHref}>
          <StrokeIcon size={18}><path d="M4.5 7h9M17.5 7h2M4.5 12h3M11.5 12h8M4.5 17h11M15.5 5v4M9.5 10v4M17.5 15v4" /></StrokeIcon>Ustawienia gospodarstwa
        </Link></li>
        <li><Link href="/gospodarstwo#nowe-gospodarstwo">
          <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>Nowe gospodarstwo
        </Link></li>
      </ul>
    </details>
  );

  return (
    <div className="shell">
      <aside className="shell-sidebar" aria-label="Life OS">
        <Link className="shell-brand" href="/"><Mark /><span>Life OS</span></Link>
        {switcher}
        <nav aria-label="Moduły">{nav}</nav>
        <div className="shell-account">
          <span className="shell-account-avatar" aria-hidden="true">{userName.trim().charAt(0).toUpperCase()}</span>
          <span className="shell-account-name">{userName}</span>
          <LogOutButton />
        </div>
      </aside>
      <header className="shell-topbar">
        <Link className="shell-brand" href="/"><Mark /><span>Life OS</span></Link>
        <details className="shell-menu">
          <summary aria-label="Menu"><StrokeIcon size={22}><path d="M4 7h16M4 12h16M4 17h16" /></StrokeIcon></summary>
          <div className="shell-menu-panel">
            {switcher}
            <nav aria-label="Moduły">{nav}</nav>
            <div className="shell-account">
              <span className="shell-account-avatar" aria-hidden="true">{userName.trim().charAt(0).toUpperCase()}</span>
              <span className="shell-account-name">{userName}</span>
              <LogOutButton />
            </div>
          </div>
        </details>
      </header>
      <div className="shell-main">{children}</div>
    </div>
  );
}
