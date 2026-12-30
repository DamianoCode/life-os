"use client";

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { recipePhotoHref } from "@/modules/kitchen/photo/href";
import { StrokeIcon } from "../icons";
import { photoAccept, photoFailure, preparePhoto, type PreparedPhoto } from "./photo-image";

export type PhotoChoice = { kind: "keep" } | { kind: "remove" } | { kind: "set"; prepared: PreparedPhoto };

function CameraIcon() {
  return <StrokeIcon size={24}><path d="M4.5 8h3l1.5-2.5h6L16.5 8h3v11h-15zM12 16.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5z" /></StrokeIcon>;
}

/** The system's picker (camera or gallery on a phone) behind a button of its own, and the chosen file made small. */
export function usePhotoPicker(onReady: (prepared: PreparedPhoto) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);
  // An unmounted form takes no photo any more.
  useEffect(() => () => { latest.current = -1; }, []);

  async function choose(file: File) {
    const turn = ++latest.current;
    setError("");
    setPreparing(true);
    try {
      const prepared = await preparePhoto(file);
      if (turn === latest.current) onReady(prepared);
    } catch {
      if (turn === latest.current) setError(photoFailure);
    } finally {
      if (turn === latest.current) setPreparing(false);
    }
  }

  const picker = (
    <input ref={input} type="file" accept={photoAccept} className="sr-only" tabIndex={-1} aria-hidden="true" data-photo-input=""
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Lets the same file be chosen again.
        event.target.value = "";
        if (file) void choose(file);
      }} />
  );
  return { picker, open: () => input.current?.click(), preparing, error, clearError: () => setError("") };
}

/** An address for showing the chosen photo before it is saved. */
export function usePhotoUrl(prepared: PreparedPhoto | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!prepared) return setUrl(null);
    const made = URL.createObjectURL(prepared.photo);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [prepared]);
  return url;
}

/** The focused button has gone or was disabled, so nothing has the focus (or still something inside `place`). */
export const focusIsLost = (place: Element | null) =>
  document.activeElement === null || document.activeElement === document.body || Boolean(place?.contains(document.activeElement));

/** The place of a missing photo: the whole area opens the picker. */
export function PhotoArea({ busy, disabled, onClick, hint, className = "", ref }: {
  busy: string | null; disabled: boolean; onClick: () => void; hint: string; className?: string; ref?: Ref<HTMLButtonElement>;
}) {
  const hintId = useId();
  return (
    <button ref={ref} type="button" className={`photo-area ${className}`} disabled={disabled || busy !== null} onClick={onClick} aria-describedby={hintId}
      aria-label={busy ?? "Dodaj zdjęcie"}>
      <span className="photo-area-icon" aria-hidden="true"><CameraIcon /></span>
      <span className="photo-area-text"><strong>{busy ?? "Dodaj zdjęcie"}</strong><small id={hintId}>{hint}</small></span>
    </button>
  );
}

/**
 * "Zdjęcie" of the recipe form: choose, replace or remove, with a preview. It saves nothing by itself; the form sends the
 * choice with the rest. Hidden without JavaScript (globals.css), which makes the photo small enough to send.
 */
export function PhotoField({ current, choice, onChange, onPreparing, ready, error }: {
  /** The recipe's saved photo. */
  current: { id: string } | null;
  choice: PhotoChoice;
  onChange: (choice: PhotoChoice) => void;
  /** The form waits with saving until the chosen photo is ready. */
  onPreparing: (preparing: boolean) => void;
  /** React runs in the browser. */
  ready: boolean;
  error?: string;
}) {
  const labelId = useId();
  const errorId = useId();
  const chooseRef = useRef<HTMLButtonElement>(null);
  const { picker, open, preparing, error: pickError, clearError } = usePhotoPicker((prepared) => onChange({ kind: "set", prepared }));
  const [refocus, setRefocus] = useState(0);
  const chosen = choice.kind === "set" ? choice.prepared : null;
  const chosenUrl = usePhotoUrl(chosen);

  useEffect(() => { onPreparing(preparing); }, [preparing, onPreparing]);
  // Choosing disables the pressed button or replaces it, and the focus is gone with it.
  const wasPreparing = useRef(false);
  useEffect(() => {
    if (wasPreparing.current && !preparing && focusIsLost(null)) chooseRef.current?.focus();
    wasPreparing.current = preparing;
  }, [preparing]);
  // Removing and restoring replace the pressed button, so the focus goes to the one that took its place.
  useEffect(() => { if (refocus > 0) chooseRef.current?.focus(); }, [refocus]);

  const has = chosen !== null || (choice.kind === "keep" && current !== null);
  const src = chosen ? chosenUrl : has && current ? recipePhotoHref(current.id, "duze") : null;
  const message = pickError || error;
  const change = (next: PhotoChoice) => {
    clearError();
    onChange(next);
    setRefocus((count) => count + 1);
  };

  return (
    <div className="recipe-photo-field" role="group" aria-labelledby={labelId} aria-describedby={message ? errorId : undefined}>
      <span id={labelId} className="recipe-photo-label">Zdjęcie <span className="optional">(opcjonalnie)</span></span>
      {has ? (
        <>
          <div className="recipe-photo-preview">
            {src && <img src={src} alt={chosen ? "Podgląd wybranego zdjęcia" : "Obecne zdjęcie przepisu"} />}
          </div>
          <div className="recipe-photo-buttons">
            <button ref={chooseRef} type="button" className="secondary" disabled={!ready || preparing} onClick={open}>
              {preparing ? "Przygotowuję…" : "Zmień zdjęcie"}
            </button>
            <button type="button" className="secondary recipe-photo-remove" disabled={!ready || preparing}
              onClick={() => change({ kind: current ? "remove" : "keep" })}>Usuń zdjęcie</button>
          </div>
        </>
      ) : (
        <>
          <PhotoArea ref={chooseRef} busy={preparing ? "Przygotowuję zdjęcie…" : null} disabled={!ready} onClick={open} hint="Zrób je teraz albo wybierz z galerii." />
          {choice.kind === "remove" && (
            <div className="recipe-photo-buttons">
              <button type="button" className="secondary" disabled={preparing} onClick={() => change({ kind: "keep" })}>Przywróć poprzednie</button>
            </div>
          )}
        </>
      )}
      <p role="status" className="recipe-photo-status">
        {choice.kind === "remove" ? "Zdjęcie zniknie po zapisaniu przepisu." : chosen ? "Zdjęcie zapisze się razem z przepisem." : ""}
      </p>
      {message && <p id={errorId} role="alert" className="form-error">{message}</p>}
      {picker}
    </div>
  );
}
