"use client";

import { startTransition, useState } from "react";
import type { Theme } from "@/lib/theme";
import { chooseThemeAction } from "@/modules/account/theme-action";
import { FormMessage } from "../forms";
import { showTheme } from "./show-theme";

const options = [
  { value: null, label: "Jak w systemie" },
  { value: "light", label: "Jasny" },
  { value: "dark", label: "Ciemny" },
] as const;

/** The page changes with the tap; saving follows. Without JavaScript the same form has a button. */
export function ThemeChoice({ theme }: { theme: Theme | null }) {
  const [chosen, setChosen] = useState(theme);
  const [error, setError] = useState<string>();

  function choose(next: Theme | null) {
    const before = chosen;
    const form = new FormData();
    form.set("theme", next ?? "");
    setChosen(next);
    setError(undefined);
    showTheme(next);
    startTransition(async () => {
      try {
        await chooseThemeAction(form);
      } catch {
        showTheme(before);
        setChosen(before);
        setError("Nie udało się zapisać wyboru. Sprawdź połączenie i spróbuj ponownie.");
      }
    });
  }

  return (
    <form action={chooseThemeAction} className="theme-choice">
      <fieldset className="task-scope-toggle">
        <legend className="sr-only">Motyw</legend>
        {options.map(({ value, label }) => (
          <label key={label}>
            <input type="radio" name="theme" value={value ?? ""} checked={chosen === value} onChange={() => choose(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <FormMessage state={{ error }} />
      <button className="secondary theme-choice-save">Zapisz wygląd</button>
    </form>
  );
}
