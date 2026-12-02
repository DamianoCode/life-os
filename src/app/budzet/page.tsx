import { randomUUID } from "node:crypto";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { formatMonth, householdDay, monthSchema } from "@/modules/budget/plan";
import { BudgetAccessError, readBudgetPlan } from "@/modules/budget/service";
import { LogOutButton } from "../forms";
import { BudgetForm } from "./budget-form";
import { ExpenseForm } from "./expense-form";
import { ExpenseOverview } from "./expense-overview";

export const metadata = { title: "Plan budżetu" };

export default async function BudgetPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; miesiac?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const parsedMonth = monthSchema.safeParse(query.miesiac);
  const today = householdDay();
  const month = parsedMonth.success ? parsedMonth.data : today.slice(0, 7);
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];
  const budget = household ? await readBudgetPlan(session.user.id, { householdId: household.id, month }).catch((error: unknown) => {
    if (error instanceof BudgetAccessError) return null;
    throw error;
  }) : null;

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
          <Link className="section-link" href={household ? `/?dom=${encodeURIComponent(household.id)}` : "/"}>Wróć do zadań</Link>
          <h1>Plan budżetu</h1>
          {households.length > 1 && (
            <nav className="scope-nav" aria-label="Gospodarstwo">
              {households.map(({ id, name }) => (
                <Link key={id} href={`/budzet?dom=${encodeURIComponent(id)}&miesiac=${month}`}
                  aria-current={household?.id === id ? "page" : undefined}>{name}</Link>
              ))}
            </nav>
          )}
        </div>
        {household && budget ? (
          <>
            <div className="budget-period">
              <div><h2>{household.name}</h2><p>{formatMonth(month)} · kwoty w PLN</p></div>
              <form className="field-stack budget-period-form" action="/budzet">
                <input type="hidden" name="dom" value={household.id} />
                <label>Miesiąc<input key={month} type="month" name="miesiac" defaultValue={month} required /></label>
                <button className="secondary">Pokaż miesiąc</button>
              </form>
            </div>
            {query.miesiac && !parsedMonth.success && <p className="form-error">Nieprawidłowy miesiąc. Wyświetlam bieżący plan.</p>}
            <div className="dashboard-grid expense-grid">
              {month <= today.slice(0, 7) && (
                <ExpenseForm key={`${household.id}:${month}`} householdId={household.id} month={month} today={today}
                  requestKey={randomUUID()} payers={budget.contributions.map(({ userId, name }) => ({ userId, name }))}
                  currentUserId={session.user.id} />
              )}
              <ExpenseOverview expenses={budget.expenses} limits={budget.limits} revision={budget.revision} />
            </div>
            <section className="budget-planning" aria-labelledby="budget-plan-heading">
              <h2 id="budget-plan-heading">Edytuj plan miesiąca</h2>
              <BudgetForm key={`${household.id}:${month}`} householdId={household.id} month={month}
                plan={{ revision: budget.revision, limits: budget.limits, contributions: budget.contributions,
                  formerContributions: budget.formerContributions }} />
            </section>
          </>
        ) : (
          <p>{query.dom || households.length ? "To gospodarstwo jest niedostępne." : "Utwórz gospodarstwo, aby rozpocząć planowanie budżetu."}</p>
        )}
      </main>
    </>
  );
}
