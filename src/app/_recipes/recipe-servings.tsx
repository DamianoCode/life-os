"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { plural } from "./recipe-text";

export const maxServings = 50;

type ServingsState = readonly [number, (next: number) => void];
const ServingsContext = createContext<ServingsState | null>(null);

/**
 * The serving count currently shown on a recipe page, shared by the ingredient list and "Dodaj do listy zakupów",
 * so the shopping sheet starts from what the cook is looking at. Nothing is saved.
 */
export function RecipeServingsProvider({ servings, children }: { servings: number; children: ReactNode }) {
  const [shown, setShown] = useState(servings);
  return <ServingsContext value={[shown, setShown]}>{children}</ServingsContext>;
}

/** The shared serving count, or a local one outside a provider. */
export function useShownServings(servings: number): ServingsState {
  const shared = useContext(ServingsContext);
  const local = useState(servings);
  return shared ?? local;
}

export function ServingsStepper({ value, onChange, label = "Liczba porcji", outputLabel = "Porcje" }: {
  value: number;
  onChange: (next: number) => void;
  /** Names of the group and of the count; a second stepper on the page needs its own. */
  label?: string;
  outputLabel?: string;
}) {
  return (
    <div className="servings-stepper" role="group" aria-label={label}>
      <button type="button" className="quiet" aria-label="Mniej porcji" disabled={value <= 1}
        onClick={() => onChange(Math.max(1, value - 1))}>
        <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 12h12" /></svg>
      </button>
      <output aria-live="polite" aria-label={outputLabel}>
        <strong>{value}</strong> {plural(value, "porcja", "porcje", "porcji")}
      </output>
      <button type="button" className="quiet" aria-label="Więcej porcji" disabled={value >= maxServings}
        onClick={() => onChange(Math.min(maxServings, value + 1))}>
        <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 6v12M6 12h12" /></svg>
      </button>
    </div>
  );
}

