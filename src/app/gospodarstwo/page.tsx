import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { isInstanceAdmin } from "@/lib/registration";
import { APP_INVITATIONS_PATH } from "@/modules/registration/app-invitation-link";
import { AppShell } from "../app-shell";
import { CreateHouseholdForm } from "../forms";
import { HouseholdManagement } from "../household-management";

export const metadata = { title: "Gospodarstwo" };
export const viewport = { viewportFit: "cover" };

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
    <AppShell userId={session.user.id} userName={session.user.name} households={households} household={household}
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
          <div className="household-side">
            <section id="nowe-gospodarstwo" className="panel household-create" aria-labelledby="household-create-heading">
              <div className="panel-heading"><h2 id="household-create-heading">Nowe gospodarstwo</h2></div>
              <p className="household-note">
                {firstRun
                  ? "Utwórz gospodarstwo, aby dzielić zadania i budżet z domownikami. Potem zaprosisz ich e-mailem."
                  : "Osobny dom, osobne zadania wspólne i osobny budżet."}
              </p>
              <CreateHouseholdForm />
            </section>
            {isInstanceAdmin(session.user) && (
              <section className="panel household-admin" aria-labelledby="household-admin-heading">
                <div className="panel-heading"><h2 id="household-admin-heading">Administracja</h2></div>
                <p className="household-note">Zaproś kogoś do Life OS na osobne konto z własnym gospodarstwem.</p>
                <Link className="section-link" href={APP_INVITATIONS_PATH}>Zaproszenia do aplikacji</Link>
              </section>
            )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
