import { headers } from "next/headers";
import { aiEnabled } from "@/modules/ai/config";
import { NO_SHARED_LINK_PARAM, autoReadAllowed, isWebAddress, linkParam } from "@/modules/kitchen/link/shared";
import { CaptureSwitch } from "../../_capture/capture-trigger";
import { BackLink, NoHouseholdNote, recipeSession, recipesHref } from "../../_recipes/recipe-page";
import { NewRecipeForm } from "../../_recipes/new-recipe-form";
import { AppShell } from "../../app-shell";

export const viewport = { viewportFit: "cover" };

type Params = { dom?: string | string[]; link?: string | string[]; [NO_SHARED_LINK_PARAM]?: string | string[] };

/** `/przepisy/nowy` with the same `dom` and `link` (and the "no link" note); only the parameters that are set. */
function newRecipeHref(dom: string | undefined, link: string, noLink = false) {
  const query = new URLSearchParams();
  if (dom) query.set("dom", dom);
  if (link) query.set("link", link);
  if (noLink) query.set(NO_SHARED_LINK_PARAM, "1");
  const search = query.toString();
  return search ? `/przepisy/nowy?${search}` : "/przepisy/nowy";
}

export default async function NewRecipePage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const wanted = Array.isArray(params.dom) ? params.dom[0] : params.dom;
  // `?link=`: from "Udostępnij" (/przepisy/udostepnij), an iOS shortcut or a typed address.
  const link = linkParam(params.link);
  const noLink = params[NO_SHARED_LINK_PARAM] !== undefined;
  const { user, households } = await recipeSession(newRecipeHref(wanted, link, noLink));
  const household = wanted ? households.find(({ id }) => id === wanted) : households[0];
  const autoRead = isWebAddress(link) && autoReadAllowed(await headers());

  return (
    <AppShell module="przepisy" userId={user.id} userName={user.name} households={households} household={household}
      householdHref={(item) => newRecipeHref(item.id, link)}>
      <main className="page recipe-edit-page">
        <header className="recipe-header">
          <BackLink href={recipesHref(household)}>Przepisy</BackLink>
          <div className="page-title">
            <h1>Nowy przepis</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && <CaptureSwitch householdId={household.id} />}
          {wanted && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
          {noLink && (
            <p className="form-error" role="alert">Nie znalazłem linku w udostępnionej treści. Wklej go niżej albo dodaj przepis ręcznie.</p>
          )}
        </header>
        {household
          ? <NewRecipeForm householdId={household.id} cancelHref={recipesHref(household)} aiReading={aiEnabled()}
            initialLink={link} autoRead={autoRead} />
          : <NoHouseholdNote />}
      </main>
    </AppShell>
  );
}
