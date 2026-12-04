import { randomUUID } from "node:crypto";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getExpenseComparison } from "@/modules/budget/comparison";
import { formatAmount, formatMonth, householdDay, monthSchema } from "@/modules/budget/plan";
import { planBalance, shiftMonth } from "@/modules/budget/summary";
import { BudgetAccessError, readBudgetPlan } from "@/modules/budget/service";
import { AppShell } from "../app-shell";
import { BudgetForm } from "./budget-form";
import { BudgetTabs } from "./budget-tabs";
import { budgetViews, type BudgetView } from "./budget-views";
import { ExpenseForm } from "./expense-form";
import { CategoryComparison, ExpenseHistory, parseExpenseFilter } from "./expense-overview";
import { MonthPicker } from "./month-picker";
import { ArrowIcon, MonthStatus } from "./month-status";
import { GoalsMini, PlanCard, PoolCard, TrendMini } from "./overview-cards";
import { PoolContributionForm } from "./pool-contribution-form";
import { SavingsGoals } from "./savings-goals";

export const metadata = { title: "Budżet" };
export const viewport = { viewportFit: "cover" };

export default async function BudgetPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; miesiac?: string | string[]; platnik?: string | string[]; widok?: string | string[] }>;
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
  const balance = budget && planBalance({
    contributions: [...budget.contributions.map(({ amount }) => amount), ...budget.formerContributions.map(({ plannedMinor }) => plannedMinor)],
    limits: budget.limits.map(({ amount }) => amount),
    plannedSavings: planned,
  });
  const view: BudgetView = budgetViews.find((name) => name === query.widok) ?? "przeglad";
  const monthHref = (householdId: string, target: string) =>
    `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${target}${view === "przeglad" ? "" : `&widok=${view}`}`;
  const payerFilter = typeof query.platnik === "string" ? query.platnik : undefined;
  const viewHref = (householdId: string, name: BudgetView) =>
    `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${month}${payerFilter ? `&platnik=${encodeURIComponent(payerFilter)}` : ""}&widok=${name}`;

  const payers = budget?.contributions.map(({ userId, name }) => ({ userId, name })) ?? [];
  const plannedContributions = budget
    ? [...budget.contributions.map(({ amount }) => amount), ...budget.formerContributions.map(({ plannedMinor }) => plannedMinor)]
      .reduce((total, amount) => total + amount, 0n)
    : 0n;

  return (
    <AppShell module="budzet" userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/budzet?dom=${encodeURIComponent(item.id)}&miesiac=${month}`}>
      <main className="page budget-page">
        {household && budget && totals && budget.trend ? (
          <BudgetTabs initialView={view} navigationKey={`${household.id}:${month}:${payerFilter ?? ""}`}
            expenseCount={budget.expenses.filter(({ adjustments }) => !adjustments.some(({ kind }) => kind === "cancellation")).length} planWarning={budget.revision > 0 && (balance ?? 0n) < 0n} canAdd={!future}
            hrefs={Object.fromEntries(budgetViews.map((name) => [name, viewHref(household.id, name)])) as Record<BudgetView, string>}
            header={<>
              <div className="page-title">
                <h1>Budżet</h1>
                <p>{household.name}</p>
              </div>
              <nav className="month-nav" aria-label="Miesiąc budżetu">
                <Link className="month-nav-step" href={monthHref(household.id, shiftMonth(month, -1))}
                  aria-label={`Poprzedni miesiąc: ${formatMonth(shiftMonth(month, -1))}`}><ArrowIcon direction="left" /></Link>
                <form className="month-nav-form" action="/budzet">
                  <input type="hidden" name="dom" value={household.id} />
                  <input type="hidden" name="widok" defaultValue={view} />
                  <MonthPicker key={month} month={month} />
                </form>
                <Link className="month-nav-step" href={monthHref(household.id, shiftMonth(month, 1))}
                  aria-label={`Następny miesiąc: ${formatMonth(shiftMonth(month, 1))}`}><ArrowIcon direction="right" /></Link>
              </nav>
              {query.miesiac && !parsedMonth.success && <p className="form-error">Nieprawidłowy miesiąc. Wyświetlam bieżący plan.</p>}
            </>}>
            <div className="budget-overview" data-tab="przeglad">
              <div className="overview-main">
                <MonthStatus month={month} today={today} spent={totals.totalSpent} limit={totals.totalLimit} hasPlan={budget.revision > 0}>
                  {!future && (
                    <ExpenseForm key={`${session.user.id}:${household.id}:${month}`} householdId={household.id} month={month} today={today}
                      requestKey={randomUUID()} payers={payers} currentUserId={session.user.id} goals={budget.savings} />
                  )}
                  <a className={`${budget.revision ? "secondary" : "primary"} budget-plan-link`} href="#budget-plan-heading">{planAction}</a>
                </MonthStatus>
                <CategoryComparison totals={totals} revision={budget.revision} />
              </div>
              <div className="overview-side">
                <PoolCard balance={budget.pool.balance} reserved={reserved} monthContributions={budget.pool.monthContributions}
                  plannedContributions={plannedContributions} />
                <PlanCard balance={balance ?? 0n} hasPlan={budget.revision > 0} planAction={planAction} />
                <GoalsMini goals={budget.savings} />
                <TrendMini months={budget.trend} month={month} />
              </div>
            </div>
            <ExpenseHistory householdId={household.id} month={month} today={today} expenses={budget.expenses}
              monthAdjustments={budget.monthAdjustments} trend={budget.trend} payers={payers.map(({ name }) => name)}
              filter={parseExpenseFilter(payerFilter)} />
            <div className="budget-goals-view" data-tab="cele">
              <section className="panel budget-pool" aria-labelledby="budget-pool-heading">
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
                      month={month} today={today} requestKey={randomUUID()} currentUserId={session.user.id} members={payers} />
                  )}
                  <a className="section-link" href="#savings-heading">Cele oszczędzania</a>
                </div>
              </section>
              <SavingsGoals key={`${session.user.id}:${household.id}`} householdId={household.id} month={month} currentMonth={currentMonth}
                goals={budget.savings} availableMinor={budget.pool.balance - reserved} />
            </div>
            <section className="panel budget-plan-section" aria-labelledby="budget-plan-heading" data-tab="plan">
              <div className="panel-heading">
                <h2 id="budget-plan-heading" tabIndex={-1}>{planAction}</h2>
                <span>{monthLabel} · {household.name}</span>
              </div>
              <BudgetForm key={`${session.user.id}:${household.id}:${month}`} userId={session.user.id} householdId={household.id} month={month}
                plannedSavings={planned}
                plan={{ revision: budget.revision, limits: budget.limits, contributions: budget.contributions,
                  formerContributions: budget.formerContributions }} />
            </section>
          </BudgetTabs>
        ) : (
          <>
            <div className="page-title"><h1>Budżet</h1></div>
            <p className="panel empty-state">{query.dom || households.length ? "To gospodarstwo jest niedostępne." : "Utwórz gospodarstwo, aby rozpocząć planowanie budżetu."}</p>
          </>
        )}
      </main>
    </AppShell>
  );
}
