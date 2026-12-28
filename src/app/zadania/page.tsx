import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { completedPageSize, completedShown } from "@/modules/tasks/completed-page";
import { findTask, listCompletedTasks } from "@/modules/tasks/service";
import { getOpenTaskSnapshot } from "@/modules/tasks/snapshot";
import { AddTaskSheet } from "../_tasks/add-task-sheet";
import { OpenTask } from "../_tasks/open-task";
import { TaskGroups, TaskRows } from "../_tasks/task-groups";
import { AppShell } from "../app-shell";

export const viewport = { viewportFit: "cover" };

const scopes = {
  wszystkie: { label: "Wszystkie", empty: "Nie masz jeszcze zadań. Dodaj pierwsze — trafi do odpowiedniego dnia." },
  prywatne: { label: "Prywatne", empty: "Tu pojawią się zadania widoczne tylko dla Ciebie." },
  wspolne: { label: "Wspólne", empty: "W tym gospodarstwie nie ma jeszcze zadań." },
} as const;
type Scope = keyof typeof scopes;

function parseScope(value: string | string[] | undefined): Scope {
  if (value === "prywatny" || value === "prywatne") return "prywatne"; // "prywatny" is the earlier link format
  if (value === "wspolne") return "wspolne";
  return "wszystkie";
}

export default async function TasksPage({ searchParams }: {
  searchParams: Promise<Record<"dom" | "widok" | "ukonczone" | "zadanie", string | string[] | undefined>>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  // From a notification or the search.
  const opened = typeof query.zadanie === "string" ? query.zadanie : undefined;
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];
  // Without a household only private tasks exist, so there is nothing to switch between.
  const scope: Scope = household ? parseScope(query.widok) : "prywatne";
  const today = todayInWarsaw();
  const asked = Array.isArray(query.ukonczone) ? query.ukonczone[0] : query.ukonczone;
  const completedLimit = completedShown(asked);
  const [{ rows, people }, completed] = await Promise.all([
    getOpenTaskSnapshot(session.user.id, household?.id),
    listCompletedTasks(session.user.id, {
      householdId: household?.id, limit: completedLimit,
      scope: scope === "wszystkie" ? "all" : scope === "prywatne" ? "personal" : "household",
    }),
  ]);
  const shown = rows.filter((task) => scope === "wszystkie"
    || (scope === "prywatne" ? task.householdId === null : task.householdId === household?.id));
  // Done, or outside this view: shown on its own above the list.
  const alone = opened && !shown.some(({ id }) => id === opened) ? await findTask(session.user.id, household?.id, opened) : null;
  const listed = alone ? completed.rows.filter(({ id }) => id !== alone.id) : completed.rows;
  const scopeHref = (name: Scope, completedCount?: number) => {
    const params = new URLSearchParams();
    if (household) params.set("dom", household.id);
    if (name !== "wszystkie") params.set("widok", name);
    if (completedCount) params.set("ukonczone", String(completedCount));
    const search = params.toString();
    return search ? `/zadania?${search}` : "/zadania";
  };

  return (
    <AppShell module="zadania" userId={session.user.id} userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/zadania?dom=${encodeURIComponent(item.id)}${scope === "wszystkie" ? "" : `&widok=${scope}`}`}>
      <main className="page tasks-page">
        <header className="tasks-header">
          <div className="page-title">
            <h1>Zadania</h1>
            <p>{household ? household.name : "Prywatne"}</p>
          </div>
          {household && (
            <nav aria-label="Widok zadań" className="task-scope">
              {(Object.keys(scopes) as Scope[]).map((name) => (
                <Link key={name} href={scopeHref(name)} aria-current={scope === name ? "page" : undefined}>{scopes[name].label}</Link>
              ))}
            </nav>
          )}
          <AddTaskSheet key={household?.id ?? "personal"} household={household} people={people}
            defaultScope={scope === "wspolne" ? "household" : "personal"} />
          {opened && !alone && !shown.some(({ id }) => id === opened) && (
            <p className="form-notice" role="status">Tego zadania nie ma już na liście. Ktoś je usunął albo zmienił jego osobę lub gospodarstwo.</p>
          )}
          {query.dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        <div className="tasks-layout">
          {opened && <OpenTask id={opened} keep={alone !== null} />}
          {alone && (
            <section className="panel task-board task-alone" aria-labelledby="task-alone-heading">
              <div className="task-group-heading"><h2 id="task-alone-heading">{alone.status === "DONE" ? "Ukończone zadanie" : "Znalezione zadanie"}</h2></div>
              <TaskRows rows={[alone]} today={today} people={people} markShared={Boolean(household)} openId={alone.id} />
            </section>
          )}
          <div className="panel task-board">
            <TaskGroups rows={shown} today={today} people={people} markShared={scope === "wszystkie"} empty={scopes[scope].empty} openId={opened}
              completed={{ ...completed, rows: listed, open: asked !== undefined, olderHref: scopeHref(scope, completedLimit + completedPageSize) }} />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
