"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { calendarFeedAction, type CalendarFeedFormState } from "@/modules/calendar/feed/actions";
import { FormMessage } from "../forms";

export type CalendarFeedView = {
  created: string;
  lastUsed: string | null;
  /** The link state the forms are sent against (`feedVersion`). */
  version: string;
  /** Events the limits leave out of the feed right now. */
  omitted: number;
};

/**
 * "Subskrybuj w innym kalendarzu": create, replace or disable the private ICS link. The address is shown only in the
 * answer to "Utwórz link" (it is never stored), as a plain selectable field, so it works without JavaScript too;
 * with JavaScript there is also a copy button. Replacing and disabling ask first, in a second step that also works
 * without JavaScript.
 */
export function CalendarFeedPanel({ status }: { status: CalendarFeedView | null }) {
  const [state, action, pending] = useActionState<CalendarFeedFormState, FormData>(calendarFeedAction, {});
  const url = status ? state.url : undefined;
  const version = status?.version ?? "";

  return (
    <section className="panel feed-panel" aria-labelledby="feed-link-heading">
      <div className="panel-heading"><h2 id="feed-link-heading">Twój prywatny link</h2></div>
      <FormMessage state={state} />
      {url && <FeedAddress key={url} url={url} />}
      {status ? (
        <>
          <p className="feed-status">
            Link jest włączony od {status.created}.{" "}
            {status.lastUsed ? `Ostatnio pobrany ${status.lastUsed}.` : "Jeszcze nie został pobrany."}
          </p>
          {status.omitted > 0 && (
            <p className="cal-note feed-partial" role="note">
              Kanał zawiera tylko część wydarzeń, bo nie wszystkie mieszczą się w jego limicie. Liczba pominiętych
              wydarzeń: {status.omitted}. Pomijane są całe wydarzenia, najpierw najdawniejsze.
            </p>
          )}
          {!url && (
            <p className="feed-hint">
              Adres pokazujemy tylko raz, zaraz po utworzeniu. Jeśli go nie masz, utwórz nowy link: stary przestanie działać.
            </p>
          )}
          <div className="feed-actions">
            <ConfirmStep label="Utwórz nowy link" summaryClass="secondary" formLabel="Potwierdź nowy link">
              <p>
                Obecny adres przestanie działać od razu. Subskrypcje na wszystkich urządzeniach trzeba będzie dodać od
                nowa, z nowym adresem.
              </p>
              <FeedForm action={action} intent="rotate" version={version} pending={pending} label="Tak, utwórz nowy link" />
            </ConfirmStep>
            <ConfirmStep label="Wyłącz link" summaryClass="quiet" formLabel="Potwierdź wyłączenie linku">
              <p>
                Kalendarze, które subskrybują ten link, przestaną pobierać zmiany. Wydarzenia, które już pobrały, zostaną
                w nich, dopóki nie usuniesz tam subskrypcji. Żeby znów subskrybować, utworzysz nowy link i dodasz go od nowa.
              </p>
              <FeedForm action={action} intent="disable" version={version} pending={pending} label="Tak, wyłącz link" />
            </ConfirmStep>
          </div>
        </>
      ) : (
        <form action={action} className="feed-actions">
          <input type="hidden" name="version" value={version} />
          <button type="submit" name="intent" value="create" className="primary" disabled={pending}>
            {pending ? "Tworzenie…" : "Utwórz link"}
          </button>
        </form>
      )}
    </section>
  );
}

function FeedForm({ action, intent, version, pending, label }: {
  action: (form: FormData) => void; intent: string; version: string; pending: boolean; label: string;
}) {
  return (
    <form action={action} className="recipe-delete-actions">
      <input type="hidden" name="version" value={version} />
      <button type="submit" name="intent" value={intent} className="danger" disabled={pending}>{label}</button>
      <CancelButton />
    </form>
  );
}

/** "Anuluj" closes the step (with JavaScript; without it the summary closes it). */
function CancelButton() {
  return (
    <button type="button" className="quiet" onClick={(event) => {
      const details = event.currentTarget.closest("details");
      if (!details) return;
      details.open = false;
      details.querySelector("summary")?.focus();
    }}>Anuluj</button>
  );
}

/** The second step of a destructive action, as "Usuń wydarzenie": a disclosure that works without JavaScript. */
function ConfirmStep({ label, summaryClass, formLabel, children }: {
  label: string; summaryClass: string; formLabel: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="feed-confirm" onKeyDown={(key) => {
      // Escape closes the step and gives focus back to its summary, like "Anuluj".
      if (key.key !== "Escape" || !ref.current?.open) return;
      key.preventDefault();
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
    }}>
      <summary className={summaryClass}>{label}</summary>
      <div className="recipe-delete-confirm" role="group" aria-label={formLabel}>{children}</div>
    </details>
  );
}

function FeedAddress({ url }: { url: string }) {
  // The copy button needs JavaScript (the Clipboard API); without it the field is selected and copied by hand.
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  useEffect(() => setReady(true), []);

  return (
    <div className="feed-address field-stack">
      <label>Adres kalendarza
        <input type="text" readOnly value={url} spellCheck={false} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
      </label>
      <p className="feed-save"><strong>Zapisz adres, np. w menedżerze haseł. Później go nie zobaczysz.</strong></p>
      {ready && (
        <div className="feed-address-actions">
          <button type="button" className="primary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied("yes");
            } catch {
              setCopied("no");
            }
          }}>Kopiuj adres</button>
        </div>
      )}
      {copied === "yes" && <p role="status" className="form-notice">Skopiowano adres.</p>}
      {copied === "no" && <p role="alert" className="form-error">Nie udało się skopiować. Zaznacz adres w polu i skopiuj go ręcznie.</p>}
    </div>
  );
}
