"use client";

import { useActionState, useEffect, useState } from "react";
import { calendarFeedAction, type CalendarFeedFormState } from "@/modules/calendar/feed/actions";
import { FormMessage } from "../forms";

/**
 * "Subskrybuj w innym kalendarzu": create, replace or disable the private ICS link. The address is shown only in the
 * answer to "Utwórz link" (it is never stored), as a plain selectable field, so it works without JavaScript too;
 * with JavaScript there is also a copy button.
 */
export function CalendarFeedPanel({ status }: { status: { created: string; lastUsed: string | null } | null }) {
  const [state, action, pending] = useActionState<CalendarFeedFormState, FormData>(calendarFeedAction, {});
  const urls = status ? state.urls : undefined;

  return (
    <section className="panel feed-panel" aria-labelledby="feed-link-heading">
      <div className="panel-heading"><h2 id="feed-link-heading">Twój prywatny link</h2></div>
      <FormMessage state={state} />
      {urls && <FeedAddress https={urls.https} webcal={urls.webcal} />}
      {status ? (
        <>
          <p className="feed-status">
            Link jest włączony od {status.created}.{" "}
            {status.lastUsed ? `Ostatnio pobrany ${status.lastUsed}.` : "Jeszcze nie został pobrany."}
          </p>
          {!urls && (
            <p className="feed-hint">
              Adres pokazujemy tylko raz, zaraz po utworzeniu. Jeśli go nie masz, utwórz nowy link: stary przestanie działać.
            </p>
          )}
          <form action={action} className="feed-actions">
            <button type="submit" name="intent" value="create" className="secondary" disabled={pending}>Utwórz nowy link</button>
            <button type="submit" name="intent" value="disable" className="quiet" disabled={pending}>Wyłącz link</button>
          </form>
          <p className="feed-hint">„Utwórz nowy link” i „Wyłącz link” od razu odcinają stary adres we wszystkich kalendarzach, które go subskrybują.</p>
        </>
      ) : (
        <form action={action} className="feed-actions">
          <button type="submit" name="intent" value="create" className="primary" disabled={pending}>
            {pending ? "Tworzenie…" : "Utwórz link"}
          </button>
        </form>
      )}
    </section>
  );
}

function FeedAddress({ https, webcal }: { https: string; webcal: string }) {
  // The copy button needs JavaScript (the Clipboard API); without it the field is selected and copied by hand.
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  useEffect(() => setReady(true), []);

  return (
    <div className="feed-address field-stack">
      <label>Adres kalendarza
        <input type="text" readOnly value={https} spellCheck={false} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
      </label>
      <div className="feed-address-actions">
        {ready && (
          <button type="button" className="primary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(https);
              setCopied("yes");
            } catch {
              setCopied("no");
            }
          }}>Kopiuj adres</button>
        )}
        <a className="secondary feed-webcal" href={webcal} rel="noreferrer">Otwórz w aplikacji kalendarza</a>
      </div>
      {copied === "yes" && <p role="status" className="form-notice">Skopiowano adres.</p>}
      {copied === "no" && <p role="alert" className="form-error">Nie udało się skopiować. Zaznacz adres w polu i skopiuj go ręcznie.</p>}
    </div>
  );
}
