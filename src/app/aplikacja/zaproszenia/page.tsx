import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isInstanceAdmin } from "@/lib/registration";
import { APP_INVITATIONS_PER_DAY, listAppInvitations } from "@/modules/registration/app-invitations";
import { listFounders } from "@/modules/registration/household-founders";
import { AppShell } from "../../app-shell";
import { HouseholdFounders, InviteToAppForm, PendingAppInvitations } from "./app-invitation-forms";

export const metadata = { title: "Zaproszenia do aplikacji" };
export const viewport = { viewportFit: "cover" };

const until = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

/** Instance administrators (ADMIN_EMAILS) only; for everyone else the page does not exist. */
export default async function AppInvitationsPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");
  if (!isInstanceAdmin(session.user)) notFound();

  const query = await searchParams;
  const [organizations, pending = [], founders = []] = await Promise.all([
    auth.api.listOrganizations({ headers: requestHeaders }),
    listAppInvitations(session.user),
    listFounders(session.user),
  ]);
  const households = organizations.sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = query.dom ? households.find(({ id }) => id === query.dom) : households[0];

  return (
    <AppShell userId={session.user.id} userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/gospodarstwo?dom=${encodeURIComponent(item.id)}`}>
      <main className="page household-page">
        <div className="page-title household-title">
          <h1>Zaproszenia do aplikacji</h1>
          <p>Nowe konto z własnym gospodarstwem</p>
        </div>
        <section className="panel household-invites app-invitations" aria-labelledby="app-invite-heading">
          <div className="panel-heading"><h2 id="app-invite-heading">Zaproś do Life OS</h2></div>
          <p className="household-note app-invitations-note">
            Zaproszona osoba zakłada konto z linku w mailu i tworzy własne gospodarstwo. Nie widzi Twoich danych.
            Link jest ważny 7 dni i działa raz. Do {APP_INVITATIONS_PER_DAY} wysyłek w ciągu 24 godzin.
          </p>
          <InviteToAppForm />
          <PendingAppInvitations invitations={pending.map(({ email, expiresAt }) => ({ email, until: until.format(expiresAt) }))} />
        </section>
        <section className="panel household-invites app-invitations" aria-labelledby="household-founders-heading">
          <div className="panel-heading"><h2 id="household-founders-heading">Kto może zakładać gospodarstwa</h2></div>
          <p className="household-note app-invitations-note">
            Ty i osoby z Twojego zaproszenia do aplikacji. Osoba zaproszona do czyjegoś gospodarstwa własnego nie założy,
            dopóki jej nie pozwolisz. Odebranie prawa nie zmienia gospodarstw, które już ma.
          </p>
          <HouseholdFounders founders={founders} />
        </section>
      </main>
    </AppShell>
  );
}
