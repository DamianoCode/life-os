import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { householdTimeZone, todayInWarsaw } from "@/lib/warsaw-date";
import { feedCutoff } from "@/modules/calendar/feed/ics";
import { calendarFeedContent, feedVersion, getCalendarFeedStatus } from "@/modules/calendar/feed/service";
import { CalendarFeedPanel } from "../../_calendar/feed-panel";
import { Arrow } from "../../_calendar/calendar-views";
import { AppShell } from "../../app-shell";

export const metadata = { title: "Subskrybuj w innym kalendarzu" };
export const viewport = { viewportFit: "cover" };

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
  // With a link, what its feed holds right now: the same reading and limits as the feed itself.
  const today = todayInWarsaw();
  const content = status ? await calendarFeedContent(session.user.id, feedCutoff(today), today) : null;
  const backHref = household ? `/kalendarz?dom=${encodeURIComponent(household.id)}` : "/kalendarz";

  return (
    <AppShell module="kalendarz" userId={session.user.id} userName={session.user.name} households={households} household={household}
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
            version: feedVersion(status), omitted: content?.omitted ?? 0,
          }} />
          <p className="cal-note feed-warning" role="note">
            <strong>Link działa jak hasło do odczytu.</strong> Każdy, kto go zna, zobaczy Twoje wydarzenia, także prywatne.
            Nie udostępniaj go. Jeśli trafił w niepowołane ręce, utwórz nowy link: stary od razu przestanie działać.
            To, co inny kalendarz już pobrał, zostaje w nim, dopóki nie usuniesz tam subskrypcji.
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
              i wybierz „Dodaj kalendarz”.
            </p>
            <h3>Apple Calendar</h3>
            <p>
              Na iPhonie i iPadzie: Ustawienia, Kalendarz (w nowszych wersjach Aplikacje, Kalendarz), Konta, Dodaj konto,
              Inne, „Dodaj subskrybowany kalendarz”, wklej adres. Na Macu: w Kalendarzu Plik, „Nowa subskrypcja kalendarza”.
            </p>
            <h3>Outlook</h3>
            <p>
              W Outlooku w przeglądarce albo w nowym Outlooku: „Dodaj kalendarz”, „Subskrybuj z sieci Web”, wklej adres
              i nadaj nazwę.
            </p>
            <p className="feed-hint">
              Inne kalendarze same decydują, jak często odświeżają subskrypcję: od kilku godzin do ponad doby (Google,
              Outlook w przeglądarce). Z Life OS nie da się tego przyspieszyć.
            </p>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
