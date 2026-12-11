import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { householdTimeZone } from "@/lib/warsaw-date";
import { getCalendarFeedStatus } from "@/modules/calendar/feed/service";
import { CalendarFeedPanel } from "../../_calendar/feed-panel";
import { Arrow } from "../../_calendar/calendar-views";
import { AppShell } from "../../app-shell";

export const metadata = { title: "Subskrybuj w innym kalendarzu" };

const when = new Intl.DateTimeFormat("pl-PL", { timeZone: householdTimeZone, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function CalendarFeedPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = typeof query.dom === "string" ? households.find(({ id }) => id === query.dom) : households[0];
  const status = await getCalendarFeedStatus(session.user.id);
  const backHref = household ? `/kalendarz?dom=${encodeURIComponent(household.id)}` : "/kalendarz";

  return (
    <AppShell module="kalendarz" userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/kalendarz/subskrypcja?dom=${encodeURIComponent(item.id)}`}>
      <main className="page feed-page">
        <Link className="quiet feed-back" href={backHref}><Arrow direction="left" />Kalendarz</Link>
        <div className="page-title">
          <h1>Subskrybuj w innym kalendarzu</h1>
          <p>Twoje wydarzenia z Life OS w Google, Apple albo Outlooku</p>
        </div>
        <div className="feed-layout">
          <CalendarFeedPanel status={status && {
            created: when.format(status.createdAt), lastUsed: status.lastUsedAt ? when.format(status.lastUsedAt) : null,
          }} />
          <p className="cal-note feed-warning" role="note">
            <strong>Link działa jak hasło do odczytu.</strong> Każdy, kto go zna, zobaczy Twoje wydarzenia, także prywatne.
            Nie udostępniaj go. Jeśli trafił w niepowołane ręce, utwórz nowy link: stary od razu przestanie działać.
          </p>
          <section className="panel feed-help" aria-labelledby="feed-content-heading">
            <div className="panel-heading"><h2 id="feed-content-heading">Co zobaczysz</h2></div>
            <ul>
              <li>Wspólne wydarzenia gospodarstw, do których teraz należysz, i Twoje prywatne wydarzenia, także cykliczne.</li>
              <li>Wydarzenia z ostatnich 12 miesięcy i wszystkie przyszłe. Bez zadań, jadłospisu, terminów i wydatków.</li>
              <li>Tylko do odczytu: zmiany wprowadzasz w Life OS, a inny kalendarz pokazuje je po odświeżeniu.</li>
            </ul>
          </section>
          <section className="panel feed-help" aria-labelledby="feed-how-heading">
            <div className="panel-heading"><h2 id="feed-how-heading">Jak dodać</h2></div>
            <h3>Google Calendar</h3>
            <p>
              Na komputerze, w calendar.google.com: przy „Inne kalendarze” wybierz „+”, potem „Z adresu URL”, wklej adres
              i wybierz „Dodaj kalendarz”. Google odświeża subskrypcje rzadko, czasem dopiero po kilkunastu godzinach.
            </p>
            <h3>Apple Calendar</h3>
            <p>
              Na iPhonie dotknij „Otwórz w aplikacji kalendarza” albo wejdź w Ustawienia, Aplikacje, Kalendarz, Konta,
              Dodaj konto, Inne, „Dodaj subskrybowany kalendarz” i wklej adres. Na Macu: Plik, „Nowa subskrypcja kalendarza”.
            </p>
            <h3>Outlook</h3>
            <p>
              W Outlooku w przeglądarce albo w nowym Outlooku: „Dodaj kalendarz”, „Subskrybuj z sieci Web”, wklej adres
              i nadaj nazwę. Outlook odświeża subskrypcję co kilka godzin.
            </p>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
