import { randomUUID } from "node:crypto";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getExpenseComparison } from "@/modules/budget/comparison";
import { formatAmount, formatMonth, householdDay, monthSchema } from "@/modules/budget/plan";
import { BudgetAccessError, readBudgetPlan } from "@/modules/budget/service";
import { LogOutButton } from "../forms";
import { BudgetForm } from "./budget-form";
import { ExpenseForm } from "./expense-form";
import { ExpenseOverview } from "./expense-overview";
import { PoolContributionForm } from "./pool-contribution-form";
import { SavingsGoals } from "./savings-goals";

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
  const currentMonth = today.slice(0, 7);
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];
  const budget = household ? await readBudgetPlan(session.user.id, { householdId: household.id, month, currentMonth }).catch((error: unknown) => {
    if (error instanceof BudgetAccessError) return null;
    throw error;
  }) : null;
  const totals = budget && getExpenseComparison(budget);
  const future = month > currentMonth;
  const monthLabel = formatMonth(month);
  const planAction = budget?.revision ? "Edytuj plan" : "Utwórz plan";
  const reserved = budget?.savings.reduce((total, goal) => total + goal.reservedMinor, 0n) ?? 0n;
  const planned = budget?.savings.reduce((total, goal) => total + goal.plannedMinor, 0n) ?? 0n;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="wordmark" href="/">Life OS</Link>
          <div className="account"><span>{session.user.name}</span><LogOutButton /></div>
        </div>
      </header>
      <main className="dashboard budget-dashboard">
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
        {household && budget && totals && budget.trend ? (
          <>
            <div className="budget-period">
              <div className="budget-period-name"><h2>{household.name}</h2><p>{monthLabel}</p></div>
              <form className="field-stack budget-period-form" action="/budzet">
                <input type="hidden" name="dom" value={household.id} />
                <label>Miesiąc<input key={month} type="month" name="miesiac" defaultValue={month} required /></label>
                <button className="secondary">Pokaż miesiąc</button>
              </form>
            </div>
            {query.miesiac && !parsedMonth.success && <p className="form-error">Nieprawidłowy miesiąc. Wyświetlam bieżący plan.</p>}
            <section className="budget-month-summary" aria-label="Podsumowanie miesiąca">
              <dl className="budget-month-amounts">
                <div><dt>Wydatki netto</dt><dd>{formatAmount(totals.totalSpent)}</dd></div>
                <div><dt>Limit miesiąca</dt><dd>{budget.revision ? formatAmount(totals.totalLimit) : "Brak planu"}</dd></div>
                {budget.revision > 0 && (
                  <div className={totals.totalSpent > totals.totalLimit ? "expense-over-limit" : undefined}>
                    <dt>{totals.totalSpent > totals.totalLimit ? "Ponad limit" : "Do limitu"}</dt>
                    <dd>{formatAmount(totals.totalSpent > totals.totalLimit
                      ? totals.totalSpent - totals.totalLimit : totals.totalLimit - totals.totalSpent)}</dd>
                  </div>
                )}
              </dl>
              <div className="budget-actions">
                {!future && (
                  <ExpenseForm key={`${session.user.id}:${household.id}:${month}`} householdId={household.id} month={month} today={today}
                    requestKey={randomUUID()} payers={budget.contributions.map(({ userId, name }) => ({ userId, name }))}
                    currentUserId={session.user.id} goals={budget.savings} />
                )}
                <a className="secondary budget-plan-link" href="#budget-plan-heading">{planAction}</a>
              </div>
              {future && <p className="expense-hint">Wydatki i wpłaty dodasz od {new Intl.DateTimeFormat("pl-PL", {
                day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
              }).format(new Date(`${month}-01T00:00:00Z`))}.</p>}
            </section>
            <section className="budget-pool" aria-labelledby="budget-pool-heading">
              <h2 id="budget-pool-heading">Wspólna pula</h2>
              <dl className="budget-month-amounts">
                <div><dt>Bieżące saldo</dt><dd>{formatAmount(budget.pool.balance)}</dd></div>
                {budget.savings.length > 0 && <>
                  <div><dt>Zarezerwowano na cele</dt><dd>{formatAmount(reserved)}</dd></div>
                  <div><dt>Dostępne na zakupy</dt><dd>{formatAmount(budget.pool.balance - reserved)}</dd></div>
                </>}
                <div><dt>Wpłaty w wybranym miesiącu</dt><dd>{formatAmount(budget.pool.monthContributions)}</dd></div>
              </dl>
              <div className="budget-actions">
                {!future && (
                  <PoolContributionForm key={`${session.user.id}:${household.id}:${month}`} householdId={household.id}
                    month={month} today={today} requestKey={randomUUID()} currentUserId={session.user.id}
                    members={budget.contributions.map(({ userId, name }) => ({ userId, name }))} />
                )}
                <a className="section-link" href="#savings-heading">Cele oszczędzania</a>
              </div>
            </section>
            <div className="budget-expenses">
              <ExpenseOverview householdId={household.id} month={month} today={today} expenses={budget.expenses}
                monthAdjustments={budget.monthAdjustments} revision={budget.revision} totals={totals} trend={budget.trend} />
            </div>
            <SavingsGoals key={`${session.user.id}:${household.id}`} householdId={household.id} month={month}
              goals={budget.savings} availableMinor={budget.pool.balance - reserved} />
            <section className="budget-planning" aria-labelledby="budget-plan-heading">
              <h2 id="budget-plan-heading" tabIndex={-1}>{planAction}</h2>
              <p className="expense-hint">{monthLabel} · {household.name}</p>
              <BudgetForm key={`${session.user.id}:${household.id}:${month}`} userId={session.user.id} householdId={household.id} month={month}
                plannedSavings={planned}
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
