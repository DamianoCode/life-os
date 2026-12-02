import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listTasks, type TaskRow } from "@/modules/tasks/service";
import { CreateHouseholdForm, LogOutButton, TaskForm, TaskStatusForm } from "./forms";
import { HouseholdManagement } from "./household-management";

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });

function TaskList({ title, empty, rows }: { title: string; empty: string; rows: TaskRow[] }) {
  return (
    <section className="task-section" aria-label={title}>
      <div className="section-heading">
        <h2>{title}</h2>
        <span>{rows.filter((task) => task.status !== "DONE").length} do zrobienia</span>
      </div>
      {rows.length === 0 ? <p className="empty">{empty}</p> : (
        <ul className="task-list">
          {rows.map((task) => (
            <li key={task.id}>
              <div>
                <p className={task.status === "DONE" ? "done" : ""}>{task.title}</p>
                {task.plannedFor && <time dateTime={task.plannedFor}>{dayFormat.format(new Date(task.plannedFor))}</time>}
              </div>
              <TaskStatusForm id={task.id} title={task.title} done={task.status === "DONE"} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; widok?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const organizations = await auth.api.listOrganizations({ headers: requestHeaders });
  const households = organizations.sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const personalOnly = query.widok === "prywatny";
  const household = personalOnly ? undefined
    : query.dom ? households.find(({ id }) => id === query.dom)
    : households[0];
  const rows = await listTasks(session.user.id, household?.id);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="wordmark" href="/">Life OS</Link>
          <div className="account"><span>{session.user.name}</span><LogOutButton /></div>
        </div>
      </header>
      <main className="dashboard">
        <div className="dashboard-heading">
          <h1>Zadania</h1>
          {households.length > 0 && (
            <nav aria-label="Widok zadań" className="scope-nav">
              <Link href="/?widok=prywatny" aria-current={personalOnly ? "page" : undefined}>Tylko prywatne</Link>
              {households.map(({ id, name }) => (
                <Link key={id} href={`/?dom=${encodeURIComponent(id)}`}
                  aria-current={household?.id === id ? "page" : undefined}>{name}</Link>
              ))}
            </nav>
          )}
          {query.dom && !household && !personalOnly && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
          {household && <Link className="section-link" href={`/budzet?dom=${encodeURIComponent(household.id)}`}>Plan budżetu</Link>}
        </div>
        <div className="dashboard-grid">
          <div>
            <TaskList title="Prywatne" empty="Tu pojawią się zadania widoczne tylko dla Ciebie."
              rows={rows.filter((task) => !task.householdId)} />
            {household && <TaskList title="Wspólne" empty="W tym gospodarstwie nie ma jeszcze zadań."
              rows={rows.filter((task) => task.householdId === household.id)} />}
          </div>
          <aside className="dashboard-aside" aria-label="Dodawanie">
            <section className="form-panel">
              <h2>Nowe zadanie</h2>
              <TaskForm key={household?.id ?? "personal"} household={household} />
            </section>
            <details className="household-form">
              <summary>Nowe gospodarstwo</summary>
              <CreateHouseholdForm />
            </details>
            {household && <HouseholdManagement key={household.id} householdId={household.id} headers={requestHeaders} />}
          </aside>
        </div>
      </main>
    </>
  );
}
