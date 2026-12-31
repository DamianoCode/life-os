import Link from "next/link";
import type { ReactNode } from "react";
import { categoryLabels, formatAmount } from "@/modules/budget/plan";
import { dueTerms, monthRows } from "@/modules/budget/bills/schedule";
import { getBills } from "@/modules/budget/bills/snapshot";
import { getBudgetSnapshot } from "@/modules/budget/snapshot";
import { barShare } from "@/modules/budget/summary";
import { addDays } from "@/lib/iso-day";
import { calendarItemKey, previewByDay } from "@/modules/calendar/group";
import { getCalendarSnapshot } from "@/modules/calendar/snapshot";
import type { CalendarKind } from "@/modules/calendar/types";
import { cookEntryHref } from "@/modules/cooking/href";
import { cardHeading } from "@/modules/pulpit/fit";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import { getShoppingSnapshot } from "@/modules/kitchen/shopping-snapshot";
import { aisleIds, type IngredientUnit } from "@/modules/kitchen/vocabulary";
import { getMealPlanSnapshot } from "@/modules/meal-plan/snapshot";
import { mealSlots } from "@/modules/meal-plan/vocabulary";
import { weekOf } from "@/modules/meal-plan/week";
import { groupPantry } from "@/modules/pantry/group";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import type { PantryLocation } from "@/modules/pantry/vocabulary";
import { nearDayLabel } from "../_calendar/calendar-text";
import { calendarHref } from "../_calendar/calendar-url";
import { EntryLink, entryMeta } from "../_calendar/calendar-views";
import { PotIcon } from "../_cooking/cook-link";
import { slotLabels } from "../_meal-plan/plan-text";
import { expiringAmount, expiringProducts, expiryPhrase, expiryTone } from "../_pantry/pantry-text";
import { groupTasks } from "@/modules/tasks/grouping";
import { getOpenTaskSnapshot } from "@/modules/tasks/snapshot";
import { plural, servingsLabel } from "../_recipes/recipe-text";
import { RecipeThumb } from "../_recipes/recipe-thumb";
import { QuickAdd } from "../_shopping/quick-add";
import { taskCount } from "../_tasks/task-dates";
import { taskFitRow } from "../_tasks/task-fit";
import { TaskRows } from "../_tasks/task-groups";
import { BillTerms } from "../budzet/bill-terms";
import { BillsTotal, termRows } from "../budzet/bills-view";
import { MonthStatus } from "../budzet/month-status";
import { GoalsMini, PlanCard, PoolCard, TrendMini } from "../budzet/overview-cards";
import { CategoryChip } from "../icons";
import { householdStartLabel } from "../household-start";
import { Money } from "../money";
import { FitItem, FitRows } from "./fit-rows";
import { categoriesNearLimit } from "./near-limit";
import { pulpitWidgetCatalog, type PulpitWidgetId, type PulpitWidgetInfo } from "./widget-catalog";

export type Household = { id: string; name: string };
export type PulpitWidgetProps = {
  userId: string;
  household?: Household;
  /** Household calendar day, ISO `YYYY-MM-DD`. */
  today: string;
};
export type PulpitWidget = PulpitWidgetInfo & { Component: (props: PulpitWidgetProps) => Promise<ReactNode> };

/** Link into one section of the household's budget, e.g. `budgetHref(home, "cele", "savings-heading")`. */
const budgetHref = (household: Household, view?: "wydatki" | "oplaty" | "cele" | "plan", anchor?: string) =>
  `/budzet?dom=${encodeURIComponent(household.id)}${view ? `&widok=${view}` : ""}${anchor ? `#${anchor}` : ""}`;

/** Shown in place of the budget widgets when there is no household to read a budget from. */
export async function NoHouseholdNote() {
  return (
    <section className="panel side-card pulpit-note" aria-label="Budżet domu">
      <p>Budżet, wspólna pula i cele pojawią się tu, gdy będziesz mieć gospodarstwo.</p>
      <Link className="panel-more" href="/gospodarstwo">{await householdStartLabel()} ›</Link>
    </section>
  );
}

function Unavailable() {
  return <p className="panel side-card pulpit-note">Budżet tego gospodarstwa jest niedostępny.</p>;
}

/**
 * The household's budget for the current month. Cached per request, so every budget widget shares one load;
 * `null` without a household or without access to it.
 */
function currentBudget(userId: string, household: Household | undefined, today: string) {
  if (!household) return Promise.resolve(undefined);
  const month = today.slice(0, 7);
  return getBudgetSnapshot(userId, household.id, month, month);
}

/** Runs `render` with the snapshot, or renders the right note when there is none. */
async function withBudget({ userId, household, today }: PulpitWidgetProps,
  render: (snapshot: NonNullable<Awaited<ReturnType<typeof getBudgetSnapshot>>>, household: Household) => ReactNode) {
  const snapshot = await currentBudget(userId, household, today);
  if (snapshot === undefined || !household) return <NoHouseholdNote />;
  if (snapshot === null) return <Unavailable />;
  return render(snapshot, household);
}

async function MonthWidget(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget, overview }, household) => (
    <MonthStatus month={props.today.slice(0, 7)} today={props.today} spent={overview.totals.totalSpent}
      limit={overview.totals.totalLimit} hasPlan={budget.revision > 0} availableMinor={overview.availableMinor} compact>
      <Link className="secondary pulpit-month-link" href={budget.revision > 0
        ? budgetHref(household) : budgetHref(household, "plan", "budget-plan-heading")}>
        {budget.revision > 0 ? "Budżet miesiąca" : "Utwórz plan"}
      </Link>
    </MonthStatus>
  ));
}

async function PoolWidget(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget, overview }, household) => (
    <PoolCard href={budgetHref(household, "cele", "budget-pool-heading")} balance={budget.pool.balance} reserved={overview.reservedMinor}
      monthContributions={budget.pool.monthContributions} plannedContributions={overview.plannedContributionsMinor} />
  ));
}

async function GoalsWidget(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget }, household) => <GoalsMini goals={budget.savings} href={budgetHref(household, "cele", "savings-heading")} />);
}

async function TrendWidget(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget }, household) => budget.trend
    ? <TrendMini href={budgetHref(household, "wydatki", "expense-trend")} months={budget.trend} month={props.today.slice(0, 7)} />
    : <Unavailable />);
}

async function PlanBalanceWidget(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget, overview }, household) => (
    <PlanCard href={budgetHref(household, "plan", "budget-plan-heading")} balance={overview.planBalanceMinor} hasPlan={budget.revision > 0}
      planAction={budget.revision ? "Edytuj plan" : "Utwórz plan"} />
  ));
}

/** The Pulpit lists bills due this many days ahead. */
const billDays = 14;
/** Lists send this many rows, more than the tallest card holds; the card shows as many as fit (fit-rows.tsx). */
const sentRows = 20;
/** Rows on a phone, where a card is as tall as its content. */
const phoneRows = 5;

/** What is left to pay this month, and the overdue and nearest bills with "Zapłacone" for a fixed amount. */
export async function BillsWidget({ userId, household, today }: PulpitWidgetProps) {
  if (!household) return <NoHouseholdNote />;
  const [bills, snapshot] = await Promise.all([getBills(userId, household.id), currentBudget(userId, household, today)]);
  if (!bills || !snapshot) return <Unavailable />;
  const month = today.slice(0, 7);
  const monthTerms = monthRows(bills, month, today);
  const due = dueTerms(bills, today, addDays(today, billDays));
  // What was settled today stays, so the answer to "Zapłacone" and "Cofnij" have their row.
  const open = [...due.overdue, ...due.upcoming];
  const all = [...monthTerms.filter(({ term }) => term.settlement?.settledOn === today), ...open]
    .sort((left, right) => left.term.dueOn.localeCompare(right.term.dueOn));
  const rows = all.slice(0, sentRows);
  return (
    <section className="panel side-card pulpit-bills" aria-labelledby="pulpit-bills-heading">
      <div className="panel-heading">
        <h2 id="pulpit-bills-heading">Stałe opłaty</h2>
        <Link className="panel-more" href={budgetHref(household, "oplaty")}>{bills.length ? "Wszystkie" : "Dodaj opłatę"} ›</Link>
      </div>
      {bills.length === 0 ? <p className="expense-hint">Czynsz, prąd i subskrypcje z terminami, żeby o żadnej nie zapomnieć.</p> : (
        <>
          <BillsTotal rows={monthTerms} month={month} today={today} />
          {rows.length > 0 && (
            <FitRows total={all.length} chrome={cardHeading("Stałe opłaty", "Wszystkie ›", 4)} phone={phoneRows}
              rows={rows.map(({ bill }) => ({
                // The amount and the button stand beside the name and the date.
                rem: 4.3, min: 5.7, wraps: [{ chars: bill.name.length, font: 1, beside: 10.3 }, { chars: 31, font: .875, beside: 10.3 }],
              }))}>
              <BillTerms householdId={household.id} rows={termRows(rows)} today={today} payers={snapshot.overview.payers} />
            </FitRows>
          )}
        </>
      )}
    </section>
  );
}

/** The categories closest to their limit, said in words like the budget's category rows. */
export async function CategoriesNearLimit(props: PulpitWidgetProps) {
  return withBudget(props, ({ budget, overview }, household) => {
    const rows = categoriesNearLimit(overview.totals.comparison, sentRows);
    return (
      <section className="panel side-card pulpit-categories" aria-labelledby="pulpit-categories-heading">
        <div className="panel-heading">
          <h2 id="pulpit-categories-heading">Wykorzystanie limitów</h2>
          <Link className="panel-more" href={budgetHref(household)}>Wszystkie ›</Link>
        </div>
        {budget.revision === 0 ? <p className="expense-hint">Ustal limity kategorii w planie budżetu.</p>
          : rows.length === 0 ? <p className="expense-hint">W tym miesiącu nic jeszcze nie wydano z limitów.</p> : (
            <FitRows total={rows.length} chrome={cardHeading("Wykorzystanie limitów", "Wszystkie ›", -.65)}
              rows={rows.map(({ category }) => ({ rem: 4.6, wraps: [{ chars: categoryLabels[category].length + 26, font: .95, beside: 3 }] }))} phone={3}><ul className="pulpit-category-list">
              {rows.map(({ category, limit, spent, remaining, tone }, index) => (
                <FitItem key={category} index={index} className={`category-row category-${tone}`} data-category={category}>
                  <CategoryChip category={category} size="sm" />
                  <div className="category-row-head">
                    <span className="category-name">{categoryLabels[category]}</span>
                    <span className="category-state">
                      {tone === "over" ? <>ponad limit o <strong><Money amount={-remaining} /></strong></>
                        : tone === "full" ? <>limit wykorzystany</>
                        : <>{tone === "near" ? "blisko limitu · " : ""}zostało <strong><Money amount={remaining} /></strong></>}
                    </span>
                  </div>
                  <div className="category-bar" aria-hidden="true">
                    {tone === "over"
                      ? <><span style={{ width: `${barShare(limit, spent)}%` }} /><span className="category-bar-over" /></>
                      : <span style={{ width: `${barShare(spent, limit)}%` }} />}
                  </div>
                  <p className="category-scale">{formatAmount(spent)} z {formatAmount(limit)}</p>
                </FitItem>
              ))}
            </ul></FitRows>
          )}
      </section>
    );
  });
}

/** Height in rem of a label over a group of rows. */
const groupRem = 2.1;

/** What comes after today: tomorrow and the rest of this week, in the Tasks screen's rows. */
export async function UpcomingTasks({ userId, household, today }: PulpitWidgetProps) {
  const { rows, people } = await getOpenTaskSnapshot(userId, household?.id);
  const groups = groupTasks(rows, today).filter(({ id }) => id === "tomorrow" || id === "week");
  const count = groups.reduce((total, group) => total + group.tasks.length, 0);
  let from = 0;
  const parts = groups.map((group) => {
    const part = { ...group, from, tasks: group.tasks.slice(0, sentRows - from) };
    from += part.tasks.length;
    return part;
  }).filter(({ tasks }) => tasks.length > 0);
  const fits = parts.flatMap(({ id, tasks }) => tasks.map((task, index) => {
    const row = taskFitRow(task, id !== "tomorrow");
    return index === 0 ? { ...row, rem: row.rem + groupRem } : row;
  }));
  const href = household ? `/zadania?dom=${encodeURIComponent(household.id)}` : "/zadania";
  return (
    <section className="panel side-card pulpit-upcoming" aria-labelledby="pulpit-upcoming-heading">
      <div className="panel-heading">
        <h2 id="pulpit-upcoming-heading">Najbliższe dni</h2>
        <Link className="panel-more" href={href}>{count ? taskCount(count) : "Zadania"} ›</Link>
      </div>
      {groups.length === 0 ? <p className="expense-hint">Na jutro i resztę tygodnia nic nie zaplanowano.</p> : (
        <FitRows rows={fits} total={count} chrome={cardHeading("Najbliższe dni", taskCount(count))} phone={sentRows} moreHref={href}>
          {parts.map((group) => (
            <FitItem key={group.id} as="div" index={group.from} className="pulpit-upcoming-group">
              <h3>{group.label}</h3>
              <TaskRows rows={group.tasks} today={today} people={people} markShared={Boolean(household)} group={group.id} fitFrom={group.from} />
            </FitItem>
          ))}
        </FitRows>
      )}
    </section>
  );
}

const aisleOrder = new Map<string, number>(aisleIds.map((aisle, index) => [aisle, index]));

/** What is left to buy, in shop order like the list itself, with the list's quick add under it. */
export async function ShoppingListWidget({ userId, household }: PulpitWidgetProps) {
  if (!household) return <NoHouseholdNote />;
  const items = await getShoppingSnapshot(userId, household.id);
  if (!items) return <p className="panel side-card pulpit-note">Lista zakupów tego gospodarstwa jest niedostępna.</p>;
  // The query keeps creation order inside an aisle; only the aisles need the shop's order.
  const toBuy = items.filter(({ checked }) => !checked)
    .sort((a, b) => (aisleOrder.get(a.aisle) ?? aisleIds.length) - (aisleOrder.get(b.aisle) ?? aisleIds.length));
  const shown = toBuy.slice(0, sentRows);
  return (
    <section className="panel side-card pulpit-shopping" aria-labelledby="pulpit-shopping-heading">
      <div className="panel-heading">
        <h2 id="pulpit-shopping-heading">Lista zakupów</h2>
        <Link className="panel-more" href={`/zakupy?dom=${encodeURIComponent(household.id)}`}>Cała lista ›</Link>
      </div>
      {toBuy.length === 0 ? (
        <p className="expense-hint">{items.length === 0 ? "Lista jest pusta." : "Wszystko kupione."}</p>
      ) : (
        <>
          <p className="pulpit-shopping-count">
            {toBuy.length} {plural(toBuy.length, "pozycja", "pozycje", "pozycji")} do kupienia
          </p>
          <FitRows total={toBuy.length} chrome={cardHeading("Lista zakupów", "Cała lista ›", 5.4)} phone={phoneRows}
            rows={shown.map(({ name }) => ({ rem: 2.47, wraps: [{ chars: name.length, font: 1, beside: 4.5 }] }))}><ul className="pulpit-shopping-list">
            {shown.map(({ id, name, quantity, unit }, index) => {
              const amount = formatQuantity(quantity, unit);
              return (
                <FitItem key={id} index={index}>
                  <span className="pulpit-shopping-name">{name}</span>
                  {amount && <span className="pulpit-shopping-amount">{amount}</span>}
                </FitItem>
              );
            })}
          </ul></FitRows>
        </>
      )}
      <QuickAdd householdId={household.id} />
    </section>
  );
}

/** The pantry's "Termin się kończy": what is past its date or due within a week, nearest first, in the same words and tones. */
export async function PantryExpiringWidget({ userId, household, today }: PulpitWidgetProps) {
  if (!household) return <NoHouseholdNote />;
  const snapshot = await getPantrySnapshot(userId, household.id);
  if (!snapshot) return <p className="panel side-card pulpit-note">Zapasy tego gospodarstwa są niedostępne.</p>;
  const rows = snapshot.rows.map(({ id, name, quantity, unit, packageQuantity, packageUnit, location, expiresOn, createdAt }) => ({
    id, name, packageQuantity, packageUnit, quantity: Number(quantity), unit: unit as IngredientUnit | null, location: location as PantryLocation, expiresOn, createdAt,
  }));
  const expiring = expiringProducts(groupPantry(rows, today));
  const shown = expiring.slice(0, sentRows);
  return (
    <section className="panel side-card pulpit-pantry" aria-labelledby="pulpit-pantry-heading">
      <div className="panel-heading">
        <h2 id="pulpit-pantry-heading">Termin się kończy</h2>
        <Link className="panel-more" href={`/zapasy?dom=${encodeURIComponent(household.id)}`}>Wszystkie zapasy ›</Link>
      </div>
      {expiring.length === 0 ? <p className="expense-hint">Nic nie kończy się w tym tygodniu.</p> : (
        <FitRows total={expiring.length} chrome={cardHeading("Termin się kończy", "Wszystkie zapasy ›")} phone={phoneRows}
          rows={shown.map((product) => {
            // "2 opak. po 500 g" fits in one line of the amount's column, more than that takes two.
            const amount = expiringAmount(product).length;
            return { rem: amount > 16 ? 5.35 : 3.85, wraps: [{ chars: product.name.length, font: 1, beside: 2 + Math.min(9, amount * .55) }] };
          })}>
          <ul className="pulpit-pantry-list">
            {shown.map((product, index) => (
              <FitItem key={product.key} index={index} className="pulpit-pantry-item" data-tone={expiryTone(product.status)}>
                <span className="pantry-expiring-mark" aria-hidden="true" />
                <span className="pantry-expiring-name">{product.name}</span>
                <span className="pantry-expiring-amount">{expiringAmount(product)}</span>
                <span className="pantry-expiring-when">{expiryPhrase(product.nearestExpiry!, today)}</span>
              </FitItem>
            ))}
          </ul>
        </FitRows>
      )}
    </section>
  );
}

/** Today's meals from the week's plan, by meal in the board's order; a recipe dish links to its recipe. */
export async function MealPlanTodayWidget({ userId, household, today }: PulpitWidgetProps) {
  if (!household) return <NoHouseholdNote />;
  const snapshot = await getMealPlanSnapshot(userId, household.id, weekOf(today));
  if (!snapshot) return <p className="panel side-card pulpit-note">Jadłospis tego gospodarstwa jest niedostępny.</p>;
  const dishes = mealSlots.flatMap((slot) => snapshot.entries
    .filter((entry) => entry.day === today && entry.slot === slot).sort((a, b) => a.position - b.position));
  const shown = dishes.slice(0, sentRows);
  const startsMeal = (index: number) => index === 0 || shown[index].slot !== shown[index - 1].slot;
  return (
    <section className="panel side-card pulpit-meals" aria-labelledby="pulpit-meals-heading">
      <div className="panel-heading">
        <h2 id="pulpit-meals-heading">Dziś w jadłospisie</h2>
        <Link className="panel-more" href={`/jadlospis?dom=${encodeURIComponent(household.id)}`}>Cały tydzień ›</Link>
      </div>
      {dishes.length === 0 ? <p className="expense-hint">Na dziś nic nie zaplanowano.</p> : (
        <FitRows total={dishes.length} chrome={cardHeading("Dziś w jadłospisie", "Cały tydzień ›")} phone={sentRows} rows={shown.map((entry, index) => ({
          rem: startsMeal(index) ? 5.4 : 3.75, wraps: [{ chars: (entry.recipeTitle ?? entry.title ?? "").length, font: 1, beside: entry.cookedAt ? 3.4 : 5.5 }],
        }))}>
          {mealSlots.map((slot) => {
            const from = shown.findIndex((entry) => entry.slot === slot);
            return from >= 0 && (
              <FitItem key={slot} as="div" index={from} className="pulpit-meals-slot">
                <h3>{slotLabels[slot]}</h3>
                <ul className="pulpit-meals-list">
                  {shown.filter((entry) => entry.slot === slot).map((entry, index) => {
                    const title = entry.recipeTitle ?? entry.title;
                    return (
                      <FitItem key={entry.id} index={from + index}>
                        <RecipeThumb photoId={entry.photoId} />
                        {entry.recipeId && entry.recipeTitle !== null
                          ? <Link className="pulpit-meals-title" href={`/przepisy/${entry.recipeId}`}>{title}</Link>
                          : <span className="pulpit-meals-title">{title}</span>}
                        <span className="pulpit-meals-meta">
                          <span>{servingsLabel(entry.servings)}</span>
                          {entry.cookedAt ? <span className="plan-cooked">ugotowane</span>
                            : entry.addedToListAt && <span className="plan-on-list">na liście</span>}
                        </span>
                        {!entry.cookedAt && (
                          <Link className="pulpit-meals-cook" href={cookEntryHref(household.id, entry.day, entry.id)} prefetch={false} title="Ugotowane">
                            <PotIcon size={20} /><span>Ugotowane</span><span className="sr-only">: {title}</span>
                          </Link>
                        )}
                      </FitItem>
                    );
                  })}
                </ul>
              </FitItem>
            );
          })}
        </FitRows>
      )}
    </section>
  );
}

/** The kinds that matter for the week ahead; meals and expenses stay in the calendar itself. */
const weekKinds: CalendarKind[] = ["event", "task", "expiry"];
/** Entries on a phone. */
const calendarPhoneRows = 8;

/**
 * Today and the next six days from the calendar: events, tasks and pantry dates, grouped by day in the agenda's rows.
 * Works without a household too, with the private events and tasks only.
 */
export async function CalendarWeekWidget({ userId, household, today }: PulpitWidgetProps) {
  const { items } = await getCalendarSnapshot(userId, household?.id, today, addDays(today, 6), weekKinds);
  // Forecasts of repeating tasks stay in the calendar: this card has room for what is really there.
  const { days, more } = previewByDay(items.filter((item) => item.kind !== "task" || !item.forecast), sentRows);
  const shown = days.flatMap((day) => day.items.map((item, index) => ({ item, starts: index === 0 })));
  const href = calendarHref({ householdId: household?.id, view: "agenda", month: today.slice(0, 7), anchor: today, kinds: null }, today);
  return (
    <section className="panel side-card pulpit-calendar" aria-labelledby="pulpit-calendar-heading">
      <div className="panel-heading">
        <h2 id="pulpit-calendar-heading">Najbliższe 7 dni</h2>
        <Link className="panel-more" href={href}>Cały kalendarz ›</Link>
      </div>
      {days.length === 0 ? <p className="expense-hint">Najbliższy tydzień jest wolny.</p> : (
        <FitRows total={shown.length + more} chrome={cardHeading("Najbliższe 7 dni", "Cały kalendarz ›")} phone={calendarPhoneRows} rows={shown.map(({ item, starts }) => ({
          rem: (entryMeta(item, today) ? 3.7 : 3.05) + (starts ? groupRem : 0),
          wraps: [{ chars: item.title.length, font: 1, beside: 3.2 }, { chars: entryMeta(item, today)?.length ?? 0, font: .875, beside: 3.2 }],
        }))}>
          {days.map((day) => {
            const from = shown.findIndex(({ item }) => item === day.items[0]);
            return (
              <FitItem key={day.date} as="div" index={from} className="pulpit-calendar-day" data-date={day.date}>
                <h3>{nearDayLabel(day.date, today)}</h3>
                <ul className="cal-entries">
                  {day.items.map((item, index) => <FitItem key={calendarItemKey(item)} index={from + index}><EntryLink item={item} today={today} /></FitItem>)}
                </ul>
              </FitItem>
            );
          })}
        </FitRows>
      )}
    </section>
  );
}

const components: Record<PulpitWidgetId, PulpitWidget["Component"]> = {
  month: MonthWidget,
  bills: BillsWidget,
  pool: PoolWidget,
  goals: GoalsWidget,
  "categories-near-limit": CategoriesNearLimit,
  trend: TrendWidget,
  "plan-balance": PlanBalanceWidget,
  "upcoming-tasks": UpcomingTasks,
  "shopping-list": ShoppingListWidget,
  "pantry-expiring": PantryExpiringWidget,
  "meal-plan-today": MealPlanTodayWidget,
  "calendar-week": CalendarWeekWidget,
};

/** Every widget the Pulpit can show, in default order, each loading its own data. */
export const pulpitWidgets: readonly PulpitWidget[] = [...pulpitWidgetCatalog]
  .sort((a, b) => a.order - b.order)
  .map((info) => ({ ...info, Component: components[info.id] }));

export const pulpitWidgetById = new Map(pulpitWidgets.map((widget) => [widget.id, widget]));
