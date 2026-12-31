import { cookies } from "next/headers";
import Link from "next/link";
import { listRecipes } from "@/modules/kitchen/recipes";
import { getWeekShoppingSource } from "@/modules/meal-plan/shopping-source";
import { getMealPlanSnapshot } from "@/modules/meal-plan/snapshot";
import { parseWeekParam, shiftWeek, weekDays, weekOf } from "@/modules/meal-plan/week";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { CookingPanel } from "../_cooking/cooking-panel";
import { MealPlanBoard } from "../_meal-plan/plan-board";
import { entryTitle } from "../_meal-plan/plan-state";
import { cellLabel, weekLabel } from "../_meal-plan/plan-text";
import { isRecipePanelFolded, recipePanelCookie } from "../_meal-plan/recipe-panel";
import { WeekShoppingSheet } from "../_meal-plan/week-shopping-sheet";
import { recipeSession, type Household } from "../_recipes/recipe-page";
import { AutoRefresh } from "../_shopping/auto-refresh";
import { AppShell } from "../app-shell";
import { HouseholdStart } from "../household-start";
import { ModuleIcon, StrokeIcon } from "../icons";

export const metadata = { title: "Jadłospis" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const planHref = (household: Household, week?: string) =>
  `/jadlospis?dom=${encodeURIComponent(household.id)}${week ? `&tydzien=${week}` : ""}`;

function Arrow({ direction }: { direction: "left" | "right" }) {
  return <StrokeIcon size={20}><path d={direction === "left" ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} /></StrokeIcon>;
}

export default async function MealPlanPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; tydzien?: string | string[]; ugotowane?: string | string[] }>;
}) {
  const { user, households } = await recipeSession();
  const query = await searchParams;
  const dom = first(query.dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const today = todayInWarsaw();
  const requested = first(query.tydzien);
  const week = parseWeekParam(requested, today);
  const thisWeek = weekOf(today);
  const [snapshot, recipes, shopping] = household ? await Promise.all([
    getMealPlanSnapshot(user.id, household.id, week),
    listRecipes(user.id, household.id),
    getWeekShoppingSource(user.id, household.id, week),
  ]) : [null, [], null];
  const cooking = snapshot?.entries.find(({ id }) => id === first(query.ugotowane));
  const days = snapshot?.days ?? weekDays(week);
  const label = weekLabel(days);

  const heading = (
    <>
      <div className="page-title">
        <h1>Jadłospis</h1>
        {household && <p>{household.name}</p>}
      </div>
      {household && (
        <nav className="plan-week-nav" aria-label="Tydzień jadłospisu">
          <Link className="month-nav-step" href={planHref(household, shiftWeek(week, -1))}
            aria-label={`Poprzedni tydzień: ${weekLabel(weekDays(shiftWeek(week, -1)))}`}><Arrow direction="left" /></Link>
          <p className="plan-week-label" aria-live="polite">{label}</p>
          <Link className="month-nav-step" href={planHref(household, shiftWeek(week, 1))}
            aria-label={`Następny tydzień: ${weekLabel(weekDays(shiftWeek(week, 1)))}`}><Arrow direction="right" /></Link>
        </nav>
      )}
      {household && (
        <Link className="secondary plan-this-week" href={planHref(household)} aria-current={week === thisWeek ? "date" : undefined}>
          Ten tydzień
        </Link>
      )}
      {requested && requested !== week && <p className="form-error plan-header-note">Nieprawidłowy tydzień. Wyświetlam bieżący.</p>}
      {dom && !household && <p className="form-error plan-header-note">To gospodarstwo jest niedostępne.</p>}
    </>
  );
  const actions = (
    <>
      {household && snapshot && shopping && (
        <WeekShoppingSheet key={week} householdId={household.id} source={shopping}
          entryTitles={Object.fromEntries(snapshot.entries.map((entry) => [entry.id, entryTitle(entry)]))} />
      )}
      {household && (
        <Link className="secondary plan-import-link" href={`/jadlospis/import?dom=${encodeURIComponent(household.id)}`}
          title="Importuj jadłospis z pliku JSON">
          <StrokeIcon size={18}><path d="M12 4v10M8 10l4 4 4-4M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" /></StrokeIcon>
          <span className="plan-import-label">Importuj</span>
        </Link>
      )}
    </>
  );

  return (
    <AppShell module="jadlospis" userId={user.id} userName={user.name} households={households} household={household}
      householdHref={(item) => planHref(item, week === thisWeek ? undefined : week)}>
      <main className="page plan-page">
        {!household || !snapshot ? (
          <>
            <header className="plan-header">{heading}</header>
            <div className="panel recipe-empty">
              <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="jadlospis" size={24} /></span>
              <h2>Jadłospis jest wspólny dla gospodarstwa</h2>
              <HouseholdStart then="a domownicy zobaczą ten sam plan posiłków na cały tydzień." />
            </div>
          </>
        ) : (
          <>
            <AutoRefresh />
            <MealPlanBoard key={week} householdId={household.id} days={days} today={today} current={week === thisWeek}
              recipesHref={`/przepisy?dom=${encodeURIComponent(household.id)}`} heading={heading}
              actions={actions} cookingOpen={cooking !== undefined} panelFolded={isRecipePanelFolded((await cookies()).get(recipePanelCookie)?.value)}
              recipes={recipes.map(({ id, title, servings, prepMinutes, photoId }) => ({ id, title, servings, prepMinutes, photoId }))}
              entries={snapshot.entries.map(({ id, day, slot, position, recipeId, title, recipeTitle, photoId, servings, note, addedToListAt, cookedAt }) => ({
                id, day, slot, position, recipeId, title, recipeTitle, photoId, servings, note, onList: addedToListAt !== null, cooked: cookedAt !== null,
              }))} />
            {cooking && (
              <CookingPanel key={cooking.id} userId={user.id} show={{ entryId: cooking.id }} today={today} place={cellLabel(cooking.day, cooking.slot)}
                closeHref={planHref(household, week)} returnFocus={`plan-entry-menu-${cooking.id}`} />
            )}
          </>
        )}
      </main>
    </AppShell>
  );
}
