import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { householdTimeZone } from "@/lib/warsaw-date";
import { offlineWorkerEnabled } from "@/lib/offline-worker";
import { listDevices } from "@/modules/account/service";
import { getCalendarFeedStatus } from "@/modules/calendar/feed/service";
import { pushKeys } from "@/modules/notifications/config";
import { getSettings } from "@/modules/notifications/settings";
import { readTheme } from "../_theme/read-theme";
import { ThemeChoice } from "../_theme/theme-choice";
import { AppShell } from "../app-shell";
import { DeviceList, ExportForm, NameForm, PasswordForm } from "./account-forms";
import { NotificationSettingsForm, ThisDevice } from "./notifications-panel";

export const metadata = { title: "Konto" };
export const viewport = { viewportFit: "cover" };

const time = new Intl.DateTimeFormat("pl-PL", {
  timeZone: householdTimeZone, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const day = new Intl.DateTimeFormat("pl-PL", { timeZone: householdTimeZone, day: "numeric", month: "long", year: "numeric" });

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  // Changing the password replaces this device's session. The page is then rendered in the same request, where only
  // `cookies()` has the new one: `headers()` still holds the cookie the browser sent.
  const requestHeaders = new Headers(await headers());
  requestHeaders.set("cookie", (await cookies()).toString());
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
  const publicKey = pushKeys()?.publicKey;
  const [organizations, devices, settings, feed] = await Promise.all([
    auth.api.listOrganizations({ headers: requestHeaders }),
    listDevices(session.user.id, session.session.id),
    getSettings(session.user.id),
    getCalendarFeedStatus(session.user.id),
  ]);
  const households = organizations.sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const household = households.find(({ id }) => id === query.dom) ?? households[0];

  return (
    <AppShell account userId={session.user.id} userName={session.user.name} households={households} household={household}
      householdHref={(item) => `/konto?dom=${encodeURIComponent(item.id)}`}>
      <main className="page account-page">
        <div className="page-title household-title">
          <h1>Konto</h1>
          <p>Twoje dane, wygląd, hasło, urządzenia i powiadomienia</p>
        </div>
        <div className="account-layout">
          <div className="account-column">
            <section className="panel" id="dane" aria-labelledby="account-data-heading">
              <div className="panel-heading"><h2 id="account-data-heading">Dane</h2></div>
              <dl className="account-email household-note">
                <dt>Adres e-mail</dt>
                <dd>{session.user.email}</dd>
              </dl>
              <NameForm name={session.user.name} />
            </section>
            <section className="panel" id="wyglad" aria-labelledby="account-theme-heading">
              <div className="panel-heading"><h2 id="account-theme-heading">Wygląd</h2></div>
              <p className="household-note">Wybór dotyczy tylko tego urządzenia. „Jak w systemie” zmienia się razem z telefonem albo komputerem.</p>
              <ThemeChoice theme={await readTheme()} />
            </section>
            <section className="panel" id="haslo" aria-labelledby="account-password-heading">
              <div className="panel-heading"><h2 id="account-password-heading">Hasło</h2></div>
              <PasswordForm email={session.user.email} calendarLink={feed !== null} />
            </section>
            <section className="panel" id="urzadzenia" aria-labelledby="account-devices-heading">
              <div className="panel-heading"><h2 id="account-devices-heading">Urządzenia</h2></div>
              <p className="household-note">
                Urządzenia zalogowane na Twoje konto. Zgubiony telefon wyloguj od razu i zmień hasło. Ostatnią aktywność
                zapisujemy najwyżej raz na dobę.
              </p>
              <DeviceList calendarLink={feed !== null} devices={devices.map(({ id, name, current, signedInAt, lastActiveAt }) => ({
                id, name, current, signedIn: time.format(signedInAt), lastActive: day.format(lastActiveAt),
              }))} />
            </section>
          </div>
          <div className="account-column">
            <section className="panel" id="powiadomienia" aria-labelledby="account-notifications-heading">
              <div className="panel-heading"><h2 id="account-notifications-heading">Powiadomienia</h2></div>
              {publicKey ? (
                <>
                  <p className="household-note">
                    Włączasz je osobno na każdym urządzeniu. Ustawienia poniżej dotyczą całego konta. Wylogowanie urządzenia
                    kończy na nim powiadomienia.
                  </p>
                  <ThisDevice userId={session.user.id} sessionId={session.session.id} publicKey={publicKey} />
                  <NotificationSettingsForm settings={{
                    muted: settings.muted, digestTime: settings.digestTime, reviewWeekday: settings.reviewWeekday, reviewTime: settings.reviewTime, quiet: settings.quiet, hideContent: settings.hideContent,
                  }} />
                </>
              ) : (
                <p className="household-note">
                  Powiadomienia są wyłączone na tej instancji.{" "}
                  {offlineWorkerEnabled() ? "Włącza je administrator, ustawiając klucz VAPID." : "Wymagają service workera, który jest tu wyłączony."}
                </p>
              )}
            </section>
            <section className="panel" id="eksport" aria-labelledby="account-export-heading">
              <div className="panel-heading"><h2 id="account-export-heading">Eksport danych</h2></div>
              <p className="household-note">
                Jeden plik JSON: Twoje prywatne zadania i wydarzenia oraz wspólne dane gospodarstw, do których należysz.
                Bez haseł i bez prywatnych danych domowników. Plik nie jest zaszyfrowany, więc trzymaj go w bezpiecznym miejscu.
              </p>
              <ExportForm />
            </section>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
