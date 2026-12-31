"use client";

import { useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  changeNameAction, changePasswordAction, revokeDevicesAction, type AccountFormState,
} from "@/modules/account/actions";
import { FormMessage } from "../forms";

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(changeNameAction, {});
  return (
    <form action={action} className="field-stack">
      <label>Imię<input key={name} name="name" defaultValue={name} autoComplete="given-name" maxLength={64} required /></label>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz imię"}</button>
    </form>
  );
}

/**
 * Offered next to signing out the other devices, while the person has a calendar link: the link needs no session, so
 * whoever knows it would go on reading. Not ticked, because the person's own calendars stop with it.
 */
function DisableCalendarField() {
  const note = useId();
  return (
    <div className="account-calendar">
      <label className="account-check">
        <input type="checkbox" name="disableCalendar" aria-describedby={note} />Wyłącz też link kalendarza
      </label>
      <small id={note}>
        Link działa bez logowania: kto go zna, widzi Twoje wydarzenia. Po wyłączeniu utworzysz nowy i dodasz kalendarz od nowa.
      </small>
    </div>
  );
}

/**
 * Folded until needed. A refused change keeps the form open; after a successful one it folds and the answer stands in its place.
 * The fields empty themselves after every answer (React resets the form), so no password stays in the page.
 */
export function PasswordForm({ email, calendarLink }: { email: string; calendarLink: boolean }) {
  const [state, action, pending] = useActionState<AccountFormState, FormData>(changePasswordAction, {});
  // From the state, not only the effect: without JavaScript the answer is a whole new page.
  const [open, setOpen] = useState(Boolean(state.error));
  const form = useRef<HTMLFormElement>(null);
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.notice) {
      setOpen(false);
      status.current?.focus();
    }
    if (state.field) form.current?.querySelector<HTMLInputElement>(`[name="${state.field}"]`)?.focus();
  }, [state]);
  const invalid = (field: AccountFormState["field"]) => state.field === field
    ? { "aria-invalid": true, "aria-describedby": "account-password-error" } : {};

  return (
    <>
      <div ref={status} tabIndex={-1} className="account-password-status"><FormMessage state={{ notice: state.notice }} /></div>
      <details className="account-password" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="secondary">Zmień hasło</summary>
        <form ref={form} action={action} className="field-stack">
          {/* Tells a password manager which account's password changes. */}
          <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
          <label>Obecne hasło
            <input name="current" type="password" autoComplete="current-password" maxLength={128} required {...invalid("current")} />
          </label>
          <div>
            <label htmlFor="account-new-password">Nowe hasło</label>
            <input id="account-new-password" name="next" type="password" autoComplete="new-password" minLength={12} maxLength={128} required
              aria-describedby="account-password-rules" {...invalid("next")} />
            <small id="account-password-rules">Minimum 12 znaków</small>
          </div>
          <label>Powtórz nowe hasło
            <input name="confirmation" type="password" autoComplete="new-password" maxLength={128} required {...invalid("confirmation")} />
          </label>
          <label className="account-check"><input type="checkbox" name="revokeOthers" defaultChecked />Wyloguj pozostałe urządzenia</label>
          {calendarLink && <DisableCalendarField />}
          <div id="account-password-error"><FormMessage state={{ error: state.error }} /></div>
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz nowe hasło"}</button>
        </form>
      </details>
    </>
  );
}

export type DeviceView = { id: string; name: string; current: boolean; signedIn: string; lastActive: string };

/** Listed at once: this device and the ones used last. The rest unfolds. */
const devicesAtOnce = 3;

function DeviceRow({ device, action, pending }: { device: DeviceView; action: (form: FormData) => void; pending: boolean }) {
  return (
    <li>
      <div>
        <p className="account-device-name">{device.name}{device.current && <span> · To urządzenie</span>}</p>
        <p className="account-device-meta">
          Zalogowano {device.signedIn}. {device.current ? "Aktywne teraz." : `Ostatnia aktywność: ${device.lastActive}.`}
        </p>
      </div>
      {!device.current && (
        <form action={action}>
          <input type="hidden" name="device" value={device.id} />
          <button className="quiet" disabled={pending} aria-label={`Wyloguj — ${device.name}, zalogowano ${device.signedIn}`}>Wyloguj</button>
        </form>
      )}
    </li>
  );
}

export function DeviceList({ devices, calendarLink }: { devices: DeviceView[]; calendarLink: boolean }) {
  const [state, action, pending] = useActionState<AccountFormState, FormData>(revokeDevicesAction, {});
  const status = useRef<HTMLDivElement>(null);
  // The pressed button leaves with its row, so the focus moves to the answer.
  useEffect(() => {
    if (state.notice || state.error) status.current?.focus();
  }, [state]);

  return (
    <>
      <div ref={status} tabIndex={-1} className="account-devices-status"><FormMessage state={state} /></div>
      <ul className="membership-list">
        {devices.slice(0, devicesAtOnce).map((device) => <DeviceRow key={device.id} device={device} action={action} pending={pending} />)}
      </ul>
      {devices.length > devicesAtOnce && (
        <details className="account-devices-more">
          <summary className="quiet">
            <span className="account-devices-all">Pokaż wszystkie ({devices.length})</span><span className="account-devices-less">Pokaż mniej</span>
          </summary>
          <ul className="membership-list">
            {devices.slice(devicesAtOnce).map((device) => <DeviceRow key={device.id} device={device} action={action} pending={pending} />)}
          </ul>
        </details>
      )}
      {devices.some(({ current }) => !current) && (
        <form action={action} className="account-devices-others">
          <input type="hidden" name="others" value="1" />
          {calendarLink && <DisableCalendarField />}
          <button className="secondary" disabled={pending}>Wyloguj pozostałe</button>
        </form>
      )}
    </>
  );
}

/** A plain form post downloads the file; with JavaScript the page stays in place and can show an error. */
export function ExportForm() {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<AccountFormState>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setState({});
    try {
      const response = await fetch("/konto/eksport", { method: "POST" });
      if (!response.ok) {
        const answer = await response.json().catch(() => null) as { error?: string } | null;
        setState({ error: answer?.error ?? "Nie udało się przygotować pliku. Spróbuj ponownie." });
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "life-os-eksport.json";
      link.click();
      // Safari reads the address after the click, so it is released later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState({ notice: "Plik jest gotowy. Znajdziesz go w pobranych." });
    } catch {
      setState({ error: "Nie udało się połączyć z aplikacją. Spróbuj ponownie." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form method="post" action="/konto/eksport" onSubmit={submit} className="field-stack">
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>{pending ? "Przygotowywanie…" : "Pobierz moje dane"}</button>
    </form>
  );
}
