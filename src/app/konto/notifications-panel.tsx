"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { saveSettingsAction, sendTestAction, type NotificationFormState } from "@/modules/notifications/actions";
import { noticeKinds } from "@/modules/notifications/kinds";
import { currentEndpoint, syncPush, turnOff, turnOn, type PushState } from "../_notifications/push-client";
import { FormMessage } from "../forms";

const explanations: Record<Exclude<PushState, "on" | "off">, string> = {
  denied: "Zablokowane w przeglądarce. Odblokuj powiadomienia dla tej strony w ustawieniach przeglądarki albo telefonu, a potem otwórz ten ekran ponownie.",
  install: "",
  unsupported: "Ta przeglądarka nie obsługuje powiadomień. Zaktualizuj ją albo użyj innej. iPhone potrzebuje systemu iOS 16.4 lub nowszego.",
  insecure: "Powiadomienia działają tylko przez bezpieczne połączenie (adres zaczynający się od https://).",
};

/** This device: turning on is always a tap, because the browser asks only then. `sessionId` changes with a new password. */
export function ThisDevice({ userId, sessionId, publicKey }: { userId: string; sessionId: string; publicKey: string }) {
  const [state, setState] = useState<PushState>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<NotificationFormState>({});

  useEffect(() => {
    let current = true;
    syncPush(userId, publicKey).catch((): PushState => "off").then((next) => { if (current) setState(next); });
    return () => { current = false; };
  }, [userId, sessionId, publicKey]);

  async function run(operation: () => Promise<{ state?: PushState } & NotificationFormState>) {
    setPending(true);
    setMessage({});
    try {
      const { state: next, ...answer } = await operation();
      if (next) setState(next);
      setMessage(answer);
    } catch {
      setMessage({ error: "Nie udało się połączyć z aplikacją. Spróbuj ponownie." });
    } finally {
      setPending(false);
    }
  }
  const test = async () => {
    const send = async () => {
      const endpoint = await currentEndpoint();
      return endpoint ? sendTestAction(endpoint) : { off: true, error: "To urządzenie nie dostaje już powiadomień. Włącz je ponownie." };
    };
    let sent = await send();
    // A new password replaces the session and the server forgets this browser until the page tells it again (the effect
    // above), which may still be on its way. Turning off here would end notifications the person wants.
    if (sent.off && await syncPush(userId, publicKey) === "on") sent = await send();
    const { off, ...answer } = sent;
    if (off) await turnOff();
    return { ...answer, state: off ? "off" as const : undefined };
  };

  return (
    <div className="notice-device">
      <p className="notice-state" role="status" data-state={state}>
        <strong>To urządzenie:</strong>{" "}
        {state === undefined ? "sprawdzanie…" : state === "on" ? "włączone" : state === "off" ? "wyłączone"
          : state === "denied" ? "zablokowane" : state === "install" ? "najpierw dodaj aplikację" : "nieobsługiwane"}
      </p>
      <noscript><p className="household-note">Włączenie powiadomień wymaga JavaScriptu.</p></noscript>
      {state === "install" && (
        <>
          <p className="household-note">Na iPhonie i iPadzie powiadomienia działają tylko w aplikacji z ekranu początkowego:</p>
          <ol className="notice-steps">
            <li>Dotknij „Udostępnij” (kwadrat ze strzałką w górę).</li>
            <li>Wybierz „Do ekranu początkowego”, potem „Dodaj”.</li>
            <li>Otwórz Life OS z nowej ikony, zaloguj się i wróć na ten ekran.</li>
          </ol>
        </>
      )}
      {state && state !== "on" && state !== "off" && explanations[state] && <p className="household-note">{explanations[state]}</p>}
      {(state === "on" || state === "off") && (
        <div className="notice-actions">
          {state === "off" ? (
            <button type="button" className="primary" disabled={pending} onClick={() => run(() => turnOn(userId, publicKey))}>
              {pending ? "Włączanie…" : "Włącz na tym urządzeniu"}
            </button>
          ) : (
            <>
              <button type="button" className="secondary" disabled={pending} onClick={() => run(test)}>{pending ? "Chwila…" : "Wyślij próbne"}</button>
              <button type="button" className="quiet" disabled={pending} onClick={() => run(async () => {
                await turnOff();
                return { state: "off", notice: "Wyłączono na tym urządzeniu." };
              })}>Wyłącz</button>
            </>
          )}
        </div>
      )}
      <FormMessage state={message} />
    </div>
  );
}

export type SettingsView = { muted: readonly string[]; digestTime: string; reviewWeekday: number; reviewTime: string; quiet: { from: string; to: string } | null; hideContent: boolean };

const weekdays = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];

/** What comes, for the whole account. A plain form, so it works without JavaScript as well. */
export function NotificationSettingsForm({ settings }: { settings: SettingsView }) {
  const [state, action, pending] = useActionState(saveSettingsAction, {});
  return (
    <form action={action} className="field-stack notice-settings" aria-label="Ustawienia powiadomień" onSubmit={(submit) => {
      // Not React's form action: it resets the form afterwards, also a refused one.
      submit.preventDefault();
      const data = new FormData(submit.currentTarget);
      startTransition(() => action(data));
    }}>
      <fieldset>
        <legend>Co przychodzi</legend>
        {noticeKinds.map(({ kind, label, hint }) => (
          <div key={kind}>
            <label className="account-check">
              <input type="checkbox" name="on" value={kind} defaultChecked={!settings.muted.includes(kind)} />
              <span>{label}<small>{hint}</small></span>
            </label>
            {kind === "digest" && (
              <label className="notice-time notice-digest-time">Godzina skrótu<input name="digestTime" type="time" defaultValue={settings.digestTime} /></label>
            )}
            {kind === "review" && (
              <div className="notice-review-times">
                <label className="notice-time">Dzień przeglądu
                  <select name="reviewWeekday" defaultValue={settings.reviewWeekday}>
                    {weekdays.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
                  </select>
                </label>
                <label className="notice-time">Godzina przeglądu<input name="reviewTime" type="time" defaultValue={settings.reviewTime} /></label>
              </div>
            )}
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>Cisza nocna</legend>
        <label className="account-check">
          <input type="checkbox" name="quiet" defaultChecked={settings.quiet !== null} />
          <span>Nie przeszkadzaj w nocy
            <small>Skrót, opłaty, nowe zadania i przegląd tygodnia poczekają do rana. Zadania i wydarzenia z godziną przypomną się zawsze.</small></span>
        </label>
        <div className="notice-times">
          <label className="notice-time">Od<input name="quietFrom" type="time" defaultValue={settings.quiet?.from ?? "22:00"} /></label>
          <label className="notice-time">Do<input name="quietTo" type="time" defaultValue={settings.quiet?.to ?? "07:00"} /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Prywatność</legend>
        <label className="account-check">
          <input type="checkbox" name="hideContent" defaultChecked={settings.hideContent} />
          <span>Ukryj treść<small>Na zablokowanym ekranie zobaczysz tylko „Masz przypomnienie”.</small></span>
        </label>
      </fieldset>
      <FormMessage state={state} />
      <button className="secondary" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz ustawienia"}</button>
    </form>
  );
}
