import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { aiEnabled } from "@/modules/ai/config";
import { listHouseholdPeople } from "@/modules/tasks/service";
import { CapturePagePanel } from "../_capture/capture-page-panel";
import { recipeSession } from "../_recipes/recipe-page";
import { AppShell } from "../app-shell";

export const metadata = { title: "Dodaj" };
export const viewport = { viewportFit: "cover" };

/**
 * "Dodaj cokolwiek" as a screen: the phone's app shortcut, and where "Dodaj" in the frame leads without JavaScript. The
 * splitting needs JavaScript, so without it the page shows the way to each module's own form.
 */
export default async function CapturePage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { dom } = await searchParams;
  const wanted = Array.isArray(dom) ? dom[0] : dom;
  const { user, households } = await recipeSession(wanted ? `/dodaj?dom=${encodeURIComponent(wanted)}` : "/dodaj");
  const household = wanted ? households.find(({ id }) => id === wanted) : households[0];
  const people = household ? await listHouseholdPeople(user.id, household.id) : [];
  const query = household ? `?dom=${encodeURIComponent(household.id)}` : "";
  const forms = [
    ["Zadanie", `/zadania${query}`], ["Wydarzenie", `/kalendarz${query ? `${query}&` : "?"}panel=${todayInWarsaw()}&wydarzenie=nowe`],
    ...(household ? [["Zakupy", `/zakupy${query}`], ["Wydatek", `/budzet${query}`], ["Zapasy", `/zapasy${query}`]] : []),
  ];
  return (
    <AppShell adding userId={user.id} userName={user.name} households={households} household={household}
      householdHref={(item) => `/dodaj?dom=${encodeURIComponent(item.id)}`}>
      <main className="page capture-screen">
        <header className="page-title"><h1>Dodaj cokolwiek</h1>{household && <p>{household.name}</p>}</header>
        {wanted && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        <CapturePagePanel key={household?.id ?? "personal"} userId={user.id} household={household && { id: household.id, name: household.name }} people={people} ai={aiEnabled()} />
        <noscript>
          <p>Rozkładanie zdania na wpisy wymaga JavaScriptu. Każdą rzecz dodasz w jej module:</p>
          <ul>{forms.map(([label, href]) => <li key={label}><Link href={href}>{label}</Link></li>)}</ul>
        </noscript>
      </main>
    </AppShell>
  );
}
