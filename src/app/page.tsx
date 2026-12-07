import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { listHouseholdPeople, listTasks } from "@/modules/tasks/service";
import { AddTaskSheet } from "./_tasks/add-task-sheet";
import { TaskGroups } from "./_tasks/task-groups";
import { AppShell } from "./app-shell";
import { CreateHouseholdForm } from "./forms";
import { HouseholdManagement } from "./household-management";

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
  searchParams: Promise<{ dom?: string | string[]; widok?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];
  // Without a household only private tasks exist, so there is nothing to switch between.
  const scope: Scope = household ? parseScope(query.widok) : "prywatne";
  const today = todayInWarsaw();
  const [rows, people] = await Promise.all([
    listTasks(session.user.id, household?.id),
    household ? listHouseholdPeople(session.user.id, household.id) : Promise.resolve([]),
  ]);
  const shown = rows.filter((task) => scope === "wszystkie"
    || (scope === "prywatne" ? task.householdId === null : task.householdId === household?.id));
  const scopeHref = (name: Scope) => {
    const params = new URLSearchParams();
    if (household) params.set("dom", household.id);
    if (name !== "wszystkie") params.set("widok", name);
    const search = params.toString();
    return search ? `/?${search}` : "/";
  };

  return (
    <AppShell module="zadania" userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/?dom=${encodeURIComponent(item.id)}${scope === "wszystkie" ? "" : `&widok=${scope}`}`}>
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
          {query.dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        <div className="tasks-layout">
          <div className="panel task-board">
            <TaskGroups rows={shown} today={today} people={people} markShared={scope === "wszystkie"} empty={scopes[scope].empty} />
          </div>
          <aside className="tasks-aside" aria-label="Gospodarstwo">
            <section className="panel tasks-household">
              <div className="panel-heading">
                <h2>{household ? household.name : "Gospodarstwo"}</h2>
                {household && <Link className="panel-more" href={`/budzet?dom=${encodeURIComponent(household.id)}`}>Plan budżetu ›</Link>}
              </div>
              {!household && <p className="task-aside-hint">Utwórz gospodarstwo, aby dzielić zadania i budżet z domownikami.</p>}
              <details className="household-form">
                <summary>Nowe gospodarstwo</summary>
                <CreateHouseholdForm />
              </details>
              {household && <HouseholdManagement key={household.id} householdId={household.id} headers={requestHeaders} />}
            </section>
          </aside>
        </div>
      </main>
    </AppShell>
  );
}
