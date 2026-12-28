import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { readListPrices } from "@/modules/kitchen/prices/service";
import { getShoppingSnapshot } from "@/modules/kitchen/shopping-snapshot";
import { getWeekShoppingSource } from "@/modules/meal-plan/shopping-source";
import { getMealPlanSnapshot } from "@/modules/meal-plan/snapshot";
import { weekOf } from "@/modules/meal-plan/week";
import { reviewHref } from "@/modules/week-review/href";
import { readReview } from "@/modules/week-review/service";
import { isReviewStep, nextStep, previousStep, resumeStep, stepsFor } from "@/modules/week-review/steps";
import { daysOf, reviewableWeeks, suggestedWeek } from "@/modules/week-review/week";
import { entryTitle } from "../_meal-plan/plan-state";
import { recipeSession } from "../_recipes/recipe-page";
import { readMeals } from "../_review/meals-data";
import { MealsStep } from "../_review/meals-step";
import { PastStep } from "../_review/past-step";
import type { StepContext } from "../_review/review-bar";
import { readOverview } from "../_review/review-data";
import { ReviewFrame } from "../_review/review-frame";
import { shortWeekLabel, stepTitles, whenLabel } from "../_review/review-text";
import { ShoppingStep } from "../_review/shopping-step";
import { SummaryStep } from "../_review/summary-step";
import { WeekStep } from "../_review/week-step";
import { AutoRefresh } from "../_shopping/auto-refresh";
import { itemCount, ListEstimate } from "../_shopping/list-estimate";
import { AppShell } from "../app-shell";
import { householdStartLabel } from "../household-start";

export const metadata = { title: "Przegląd tygodnia" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<"dom" | "tydzien" | "krok", string | string[] | undefined>> }) {
  const query = await searchParams;
  const dom = first(query.dom);
  const asked = first(query.tydzien);
  const returnTo = new URLSearchParams({ ...(dom ? { dom } : {}), ...(asked ? { tydzien: asked } : {}) }).toString();
  const { user, households } = await recipeSession(returnTo ? `/przeglad?${returnTo}` : "/przeglad");
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const householdId = household?.id;
  const today = todayInWarsaw();
  const weeks = reviewableWeeks(today);
  // An address from last week (a notification opened late) leads to the week that is on now.
  const week = weeks.find((monday) => weekOf(monday) === asked) ?? suggestedWeek(today);

  const shell = (children: ReactNode) => (
    <AppShell userId={user.id} userName={user.name} households={households} household={household}
      householdHref={(item) => reviewHref({ householdId: item.id, week: week ?? undefined })}>
      <main className="page review-page">{children}</main>
    </AppShell>
  );
  if (dom && !household) return shell(<p className="form-error">To gospodarstwo jest niedostępne.</p>);
  if (!week) {
    return shell(
      <div className="review review-choice">
        <header className="review-header"><h1>Przegląd tygodnia</h1><p className="review-subtitle">Który tydzień układamy?</p></header>
        {weeks.map((monday, index) => (
          <Link key={monday} className="panel review-choice-week" href={reviewHref({ householdId, week: monday })}>
            <strong>{index === 0 ? "Ten tydzień" : "Następny tydzień"}</strong><span>{shortWeekLabel(daysOf(monday))}</span>
          </Link>
        ))}
      </div>,
    );
  }

  const [review, overview] = await Promise.all([
    readReview({ userId: user.id, householdId, week }), readOverview(user.id, householdId, week, today),
  ]);
  const gone = review.steps.map(({ step }) => step);
  const wanted = first(query.krok);
  const steps = stepsFor(overview.facts, gone, isReviewStep(wanted) ? wanted : undefined);
  const step = isReviewStep(wanted) && steps.includes(wanted) ? wanted : null;
  // The step is always in the address: it stays the same one after its last item is dealt with, and after a refresh.
  if (!step) redirect(reviewHref({ householdId, week, step: resumeStep(steps, gone, review.finished !== null) }));

  const nameOf = (id: string) => id === user.id ? "Ty" : overview.people.find(({ userId }) => userId === id)?.name ?? "ktoś z domu";
  const signature = ({ userId, at }: { userId: string; at: Date }) => `${nameOf(userId)}, ${whenLabel(at, today)}`;
  const back = previousStep(steps, step);
  const context: StepContext = { householdId, week, step, next: nextStep(steps, step), backHref: back && reviewHref({ householdId, week, step: back }) };
  const current = week === weeks[0];
  const other = current ? weeks[1] : weeks[0];
  const shared = { context, overview, userId: user.id, today };
  const homeHref = householdId ? `/?dom=${encodeURIComponent(householdId)}` : "/";

  const content = async () => {
    switch (step) {
      case "miniony": return <PastStep {...shared} />;
      case "tydzien": return <WeekStep {...shared} addHref={householdId ? `/dodaj?dom=${encodeURIComponent(householdId)}` : "/dodaj"} unlock={
        !householdId ? { text: "Jadłospis i zakupy dołączą do przeglądu, gdy będziesz mieć gospodarstwo.", href: "/gospodarstwo", label: await householdStartLabel() }
          : !overview.facts.meals ? { text: "Gdy dodasz pierwsze przepisy, przegląd zaproponuje też obiady i zakupy.", href: `/przepisy/nowy?dom=${encodeURIComponent(householdId)}`, label: "Dodaj przepis" }
            : null} />;
      case "jadlospis": return <MealsStep context={context} days={await readMeals(user.id, householdId!, week, today, review.rejections)} />;
      case "zakupy": return <Shopping userId={user.id} householdId={householdId!} context={context} today={today} />;
      case "podsumowanie": return <SummaryStep {...shared} homeHref={homeHref} finished={review.finished && signature(review.finished)} />;
    }
  };
  const days = daysOf(week);
  const title = step === "tydzien" && current ? "Ten tydzień" : stepTitles[step];
  return shell(
    <>
      <AutoRefresh />
      <ReviewFrame title={title} subtitle={`${shortWeekLabel(step === "miniony" ? overview.pastDays : days)}${household ? ` · ${household.name}` : ""}`}
        steps={steps} current={step} signed={new Map(review.steps.map((item) => [item.step, signature(item)]))} scope={{ householdId, week }}
        other={{ href: reviewHref({ householdId, week: other }), label: current ? "Przejdź do następnego tygodnia" : "Przejdź do tego tygodnia" }}>
        {await content()}
      </ReviewFrame>
    </>,
  );
}

async function Shopping({ userId, householdId, context, today }: { userId: string; householdId: string; context: StepContext; today: string }) {
  const week = weekOf(context.week);
  const [source, plan, list, prices] = await Promise.all([
    getWeekShoppingSource(userId, householdId, week), getMealPlanSnapshot(userId, householdId, week), getShoppingSnapshot(userId, householdId),
    // Only a hint; the list never waits for it.
    readListPrices(userId, householdId, today).catch(() => ({})),
  ]);
  if (!source || !plan || !list) return <p className="form-error">To gospodarstwo jest niedostępne.</p>;
  const toBuy = list.filter(({ checked }) => !checked);
  return (
    <ShoppingStep context={context} householdId={householdId} source={source} requestKey={randomUUID()}
      entryTitles={Object.fromEntries(plan.entries.map((entry) => [entry.id, entryTitle(entry)]))}>
      <p className="review-quiet">{toBuy.length === 0 ? "Lista jest pusta. Dopisz, czego jeszcze brakuje." : `Na liście: ${itemCount(toBuy.length)}. Dopisz, czego jeszcze brakuje.`}</p>
      <ListEstimate items={toBuy} prices={prices} />
    </ShoppingStep>
  );
}
