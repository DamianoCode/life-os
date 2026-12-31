import Link from "next/link";
import type { RecipeMatch, UncertainProduct } from "@/modules/kitchen/pantry-match";
import type { RecipeWithIngredients } from "@/modules/kitchen/recipes";
import { expiryPhrase, expiryTone } from "../_pantry/pantry-text";
import { RecipeThumb } from "./recipe-thumb";
import { pantryCoverageLabel, prepTimeLabel, servingsLabel } from "./recipe-text";
import { partText, unknownText } from "./stock-line";

const shortText = ({ name, need, comparison }: UncertainProduct) => {
  const part = partText(need, comparison);
  return part ? `${name} (masz ${part})` : name;
};
const unsureText = ({ name, need, comparison }: UncertainProduct) => {
  const part = partText(need, comparison);
  return `${name} (${part ? `masz ${part} i ` : ""}${unknownText(comparison)})`;
};

/**
 * "Z tego, co mam": recipe cards ranked by what the pantry covers. Each card says how many needed products are at
 * home in the amounts the recipe needs, what is missing, too little or of an unknown amount, and which near-dated products it would use up, in the same words
 * and tones as Zapasy. Server-rendered and light: "Dodaj braki do listy zakupów" is a link (`missingHref`) that opens
 * the page's one shopping sheet for that recipe.
 */
export function PantryMatches({ today, matches, missingHref }: {
  /** Warsaw calendar day of the request. */
  today: string;
  matches: readonly RecipeMatch<RecipeWithIngredients>[];
  /** The address that opens the shopping sheet with what this recipe lacks ticked. */
  missingHref: (recipeId: string) => string;
}) {
  return (
    <ul className="pantry-match-list" aria-label="Przepisy z tego, co mam">
      {matches.map(({ recipe, needed, available, missing, short, unknown, expiring }) => {
        const headingId = `pantry-match-${recipe.id}`;
        return (
          <li key={recipe.id}>
            <article className="panel pantry-match-card" aria-labelledby={headingId}>
              <div className="pantry-match-head">
                <RecipeThumb photoId={recipe.photoId} size="lg" />
                <h2 id={headingId} className="pantry-match-title">
                  <Link href={`/przepisy/${recipe.id}`}>{recipe.title}</Link>
                </h2>
                <p className="pantry-match-meta">
                  <span>{servingsLabel(recipe.servings)}</span>
                  {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
                </p>
              </div>
              <p className="pantry-match-have" data-complete={available === needed || undefined}>
                <strong>{pantryCoverageLabel(available, needed)}</strong>
                <span className="pantry-match-meter" aria-hidden="true">
                  <span style={{ inlineSize: `${Math.round((available / needed) * 100)}%` }} />
                </span>
              </p>
              {expiring.length > 0 && (
                <p className="pantry-match-uses">
                  <span className="pantry-match-label">Zużyje:</span>{" "}
                  {expiring.map((use, index) => (
                    <span key={use.key} data-tone={expiryTone(use.status)}>
                      <span className="pantry-expiring-mark" aria-hidden="true" />
                      {use.name} — <span className="pantry-match-when">{expiryPhrase(use.expiresOn, today)}</span>
                      {index < expiring.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </p>
              )}
              {missing.length > 0 && (
                <p className="pantry-match-missing">
                  <span className="pantry-match-label">Brakuje:</span> {missing.map(({ name }) => name).join(", ")}
                </p>
              )}
              {short.length > 0 && (
                <p className="pantry-match-missing">
                  <span className="pantry-match-label">Za mało:</span> {short.map(shortText).join(", ")}
                </p>
              )}
              {unknown.length > 0 && (
                <p className="pantry-match-missing">
                  <span className="pantry-match-label">Sprawdź:</span> {unknown.map(unsureText).join(", ")}
                </p>
              )}
              {available === needed && <p className="pantry-match-missing">Każdy składnik jest w domu.</p>}
              <div className="pantry-match-actions">
                <Link className="secondary" href={`/przepisy/${recipe.id}`} aria-label={`Otwórz przepis: ${recipe.title}`}>
                  Otwórz przepis
                </Link>
                {available < needed && (
                  <Link className="secondary list-sheet-button" href={missingHref(recipe.id)} scroll={false}
                    aria-label={`Dodaj braki do listy zakupów: ${recipe.title}`}>
                    <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
                      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4.5 9h15l-1.3 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3zM8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M12 12.5v4M10 14.5h4" />
                    </svg>
                    Dodaj braki do listy zakupów
                  </Link>
                )}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
