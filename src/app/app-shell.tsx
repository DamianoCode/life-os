import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { offlineWorkerEnabled } from "@/lib/offline-worker";
import { aiEnabled } from "@/modules/ai/config";
import { pushKeys } from "@/modules/notifications/config";
import { listHouseholdPeople } from "@/modules/tasks/service";
import { Mark } from "./_brand/mark";
import { CaptureHost } from "./_capture/capture-host";
import { CaptureShortcut } from "./_capture/capture-shortcut";
import { CaptureTrigger, TabbarAdd } from "./_capture/capture-trigger";
import { PushSetup } from "./_notifications/push-setup";
import { OfflineSetup } from "./_offline/offline-setup";
import { LogOutButton } from "./forms";
import { householdStartLabel, mayStartHousehold } from "./household-start";
import { ModuleIcon, StrokeIcon, type ModuleId } from "./icons";
import { RevealFound } from "./_search/reveal-found";
import { readTheme } from "./_theme/read-theme";
import { TaskNoticeHost } from "./_tasks/task-notice";
import { ThemeSync } from "./_theme/theme-sync";
import { SearchHost } from "./_search/search-host";
import { SearchShortcut, SearchTrigger } from "./_search/search-trigger";
import { KeepSignedIn } from "./keep-signed-in";
import { ShellMenu } from "./shell-menu";
import { ShellTabbar } from "./shell-tabbar";

type Household = { id: string; name: string };

type Module = { id: ModuleId; label: string; path: string };

/** Pulpit's address, shared by its module entry and the logo. */
const pulpitPath = "/";

/** The one definition of the modules and their order: the household's matters first, then the kitchen. */
const moduleGroups: { label?: string; modules: Module[] }[] = [
  {
    modules: [
      { id: "pulpit", label: "Pulpit", path: pulpitPath },
      { id: "kalendarz", label: "Kalendarz", path: "/kalendarz" },
      { id: "zadania", label: "Zadania", path: "/zadania" },
      { id: "budzet", label: "Budżet", path: "/budzet" },
    ],
  },
  {
    label: "Kuchnia",
    modules: [
      { id: "jadlospis", label: "Jadłospis", path: "/jadlospis" },
      { id: "zakupy", label: "Zakupy", path: "/zakupy" },
      { id: "zapasy", label: "Zapasy", path: "/zapasy" },
      { id: "przepisy", label: "Przepisy", path: "/przepisy" },
    ],
  },
];

/** The phone's bottom bar: the modules one tap away, with "Dodaj" between the pairs. The rest stays in "Więcej", in the order above. */
const tabbarIds: ModuleId[] = ["pulpit", "kalendarz", "zadania", "zakupy"];
const allModules = moduleGroups.flatMap(({ modules }) => modules);
const tabbarModules = tabbarIds.map((id) => allModules.find((item) => item.id === id)!);

/** A module's address, keeping the selected household. */
function moduleHref(path: string, household?: Household) {
  return household ? `${path}?dom=${encodeURIComponent(household.id)}` : path;
}

const plus = <path d="M12 5v14M5 12h14" />;
const lens = <path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" />;

/**
 * The frame shared by every module: a green sidebar on wide screens, the logo on top and a bottom bar on narrow ones.
 * The bar comes last in the document, where it is on the screen, so reading and focus order follow what is seen.
 */
export async function AppShell({ module, account: onAccount = false, adding = false, searching = false, privateView = false, userId, userName, households, household, householdHref, children }: {
  /** Highlighted module; screens outside the modules (e.g. household settings) leave it out. */
  module?: ModuleId;
  /** The `/dodaj` screen, which "Dodaj" in the frame leads to without JavaScript. */
  adding?: boolean;
  /** The `/szukaj` screen. */
  searching?: boolean;
  /** The screen shows only private things, so tasks added from the frame start private too. */
  privateView?: boolean;
  /** The account screen (/konto): highlights the account block instead of a module. */
  account?: boolean;
  userId: string;
  userName: string;
  households: Household[];
  household?: Household;
  /** Where the household switcher sends each household, keeping the current module. */
  householdHref: (household: Household) => string;
  children: ReactNode;
}) {
  // Screens without a chosen household (e.g. the account) add to the first one, like the Pulpit.
  const captureHousehold = household ?? households[0];
  const people = captureHousehold ? await listHouseholdPeople(userId, captureHousehold.id) : [];
  const captureHref = moduleHref("/dodaj", household);
  const findHref = moduleHref("/szukaj", household);
  const nav = (instance: string) => (
    <nav aria-label="Moduły" className="shell-nav">
      {moduleGroups.map(({ label, modules }) => {
        const labelId = label && `shell-${instance}-group-${label.toLowerCase()}`;
        return (
          <div key={label ?? "dom"} className="shell-nav-group">
            {label && <p className="shell-nav-label" id={labelId}>{label}</p>}
            <ul className="shell-modules" aria-labelledby={labelId}>
              {modules.map(({ id, label: name, path }) => (
                <li key={id}>
                  <Link href={moduleHref(path, household)} aria-current={module === id ? "page" : undefined}>
                    <ModuleIcon module={id} /><span>{name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
  // The logo is the way home: the same address as Pulpit, in the same household.
  const brand = <Link className="shell-brand" href={moduleHref(pulpitPath, household)}><Mark /><span>Life OS</span></Link>;
  const account = (
    <div className="shell-account">
      <Link className="shell-account-link" href={moduleHref("/konto", household)} aria-current={onAccount ? "page" : undefined}>
        <span className="shell-account-avatar" aria-hidden="true">{userName.trim().charAt(0).toUpperCase()}</span>
        <span className="shell-account-name"><small>Konto</small> {userName}</span>
      </Link>
      <LogOutButton inShell />
    </div>
  );
  const settingsHref = household ? `/gospodarstwo?dom=${encodeURIComponent(household.id)}` : "/gospodarstwo";
  const switcher = households.length === 0 ? (
    <Link className="shell-household-create" href="/gospodarstwo">
      <span className="shell-household-avatar" aria-hidden="true"><StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon></span>
      <span className="shell-household-name"><small>Dziel zadania i budżet</small>{await householdStartLabel(userId)}</span>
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
        {await mayStartHousehold(userId) && (
          <li><Link href="/gospodarstwo#nowe-gospodarstwo">
            <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>Nowe gospodarstwo
          </Link></li>
        )}
      </ul>
    </details>
  );

  // What "Więcej" stands for on this screen: a module missing from the bar, or the account.
  const inMore = onAccount ? "Konto" : allModules.find(({ id }) => id === module && !tabbarIds.includes(id))?.label;

  return (
    <div className="shell">
      <KeepSignedIn />
      <ThemeSync theme={await readTheme()} offline={offlineWorkerEnabled()} />
      <OfflineSetup userId={userId} householdIds={households.map(({ id }) => id)} enabled={offlineWorkerEnabled()} />
      <PushSetup userId={userId} publicKey={pushKeys()?.publicKey ?? null} />
      <aside className="shell-sidebar" aria-label="Life OS">
        {brand}
        {switcher}
        <CaptureTrigger href={captureHref} className="shell-add" current={adding}>
          <StrokeIcon size={20}>{plus}</StrokeIcon><span>Dodaj</span><CaptureShortcut />
        </CaptureTrigger>
        <SearchTrigger href={findHref} className="shell-search" current={searching}>
          <StrokeIcon size={20}>{lens}</StrokeIcon><span>Szukaj</span><SearchShortcut />
        </SearchTrigger>
        {nav("sidebar")}
        {account}
      </aside>
      <header className="shell-topbar">
        {brand}
        <div className="shell-topbar-actions">
          {/* Only where a screen's own save bar takes the place of the bottom one. */}
          <CaptureTrigger href={captureHref} className="shell-topbar-add" label="Dodaj cokolwiek"><StrokeIcon size={20}>{plus}</StrokeIcon><span>Dodaj</span></CaptureTrigger>
          <SearchTrigger href={findHref} className="shell-topbar-search" current={searching}><StrokeIcon size={22}>{lens}</StrokeIcon><span>Szukaj</span></SearchTrigger>
        </div>
      </header>
      <div className="shell-main">{children}</div>
      <ShellTabbar>
        <nav aria-label="Najczęstsze moduły">
          <ul className="shell-tabs">
            {tabbarModules.map(({ id, label, path }, index) => (
              <Fragment key={id}>
                {index === 2 && (
                  <li>
                    <TabbarAdd href={captureHref} className="shell-tab shell-tab-add" current={adding}>
                      <StrokeIcon size={24}>{plus}</StrokeIcon><span>Dodaj</span>
                    </TabbarAdd>
                  </li>
                )}
                <li>
                  <Link className="shell-tab" href={moduleHref(path, household)} aria-current={module === id ? "page" : undefined}>
                    <ModuleIcon module={id} size={24} /><span>{label}</span>
                  </Link>
                </li>
              </Fragment>
            ))}
          </ul>
        </nav>
        <ShellMenu current={inMore}>
          {switcher}
          {nav("menu")}
          {account}
        </ShellMenu>
      </ShellTabbar>
      <CaptureHost key={captureHousehold?.id ?? "personal"} userId={userId} household={captureHousehold && { id: captureHousehold.id, name: captureHousehold.name }}
        people={people} ai={aiEnabled()} privateView={privateView} />
      <SearchHost key={`search:${captureHousehold?.id ?? "personal"}`} userId={userId} household={captureHousehold && { id: captureHousehold.id, name: captureHousehold.name }} />
      <TaskNoticeHost />
      {/* Last: the page's own effects (a switched section, its first scroll) come before it. */}
      <RevealFound />
    </div>
  );
}
