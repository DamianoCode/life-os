import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getDashboardLayout } from "@/modules/pulpit/layout";
import { PulpitView } from "./_pulpit/pulpit-view";
import { AppShell } from "./app-shell";

export const metadata = { title: "Pulpit" };
export const viewport = { viewportFit: "cover" };

export default async function PulpitPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // Task views used to live at "/" (e.g. "/?widok=wspolne"); keep those links reaching Zadania.
  if (query.widok !== undefined) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      for (const item of value === undefined ? [] : Array.isArray(value) ? value : [value]) params.append(key, item);
    }
    redirect(`/zadania?${params}`);
  }

  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const [organizations, layout] = await Promise.all([
    auth.api.listOrganizations({ headers: requestHeaders }),
    getDashboardLayout(session.user.id),
  ]);
  const households = organizations.sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];

  return (
    <AppShell module="pulpit" userId={session.user.id} userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/?dom=${encodeURIComponent(item.id)}`}>
      <main className="page pulpit-page">
        {query.dom && !household && <p className="form-error pulpit-error">To gospodarstwo jest niedostępne.</p>}
        <PulpitView userId={session.user.id} userName={session.user.name} household={household}
          households={households.map(({ id, name }) => ({ id, name }))} widgetIds={layout} configOpen={query.dostosuj === "1"} />
      </main>
    </AppShell>
  );
}
