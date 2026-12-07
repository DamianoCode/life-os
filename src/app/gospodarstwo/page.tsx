import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AppShell } from "../app-shell";
import { CreateHouseholdForm } from "../forms";
import { HouseholdManagement } from "../household-management";

export const metadata = { title: "Gospodarstwo" };

export default async function HouseholdPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];
  const firstRun = households.length === 0;

  return (
    <AppShell userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/gospodarstwo?dom=${encodeURIComponent(item.id)}`}>
      <main className="page household-page">
        <div className="page-title household-title">
          <h1>{household?.name ?? (firstRun ? "Twoje gospodarstwo" : "Gospodarstwo")}</h1>
          <p>{household ? "Domownicy i zaproszenia" : firstRun ? "Wspólne zadania i budżet z domownikami" : "Ustawienia gospodarstwa"}</p>
        </div>
        {query.dom && !household && <p className="form-error household-error">To gospodarstwo jest niedostępne.</p>}
        <div className="household-layout">
          {household && (
            <div className="household-main">
              <HouseholdManagement key={household.id} householdId={household.id} userId={session.user.id} headers={requestHeaders} />
            </div>
          )}
          <section id="nowe-gospodarstwo" className="panel household-create" aria-labelledby="household-create-heading">
            <div className="panel-heading"><h2 id="household-create-heading">Nowe gospodarstwo</h2></div>
            <p className="household-note">
              {firstRun
                ? "Utwórz gospodarstwo, aby dzielić zadania i budżet z domownikami. Potem zaprosisz ich e-mailem."
                : "Osobny dom, osobne zadania wspólne i osobny budżet."}
            </p>
            <CreateHouseholdForm />
          </section>
        </div>
      </main>
    </AppShell>
  );
}
