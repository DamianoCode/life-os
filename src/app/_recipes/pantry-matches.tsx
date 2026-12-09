import Link from "next/link";
import type { RecipeMatch } from "@/modules/kitchen/pantry-match";
import type { RecipeWithIngredients } from "@/modules/kitchen/recipes";
import { expiryPhrase, expiryTone } from "../_pantry/pantry-text";
import { AddToListSheet } from "./add-to-list-sheet";
import { pantryCoverageLabel, prepTimeLabel, servingsLabel } from "./recipe-text";

/**
 * "Z tego, co mam": recipe cards ranked by what the pantry covers. Each card says how many products are at home,
 * what is missing and which near-dated products it would use up, in the same words and tones as Zapasy.
 * Server-rendered; "Dodaj braki do listy zakupów" is the recipe's shopping sheet with only the missing rows ticked.
 */
export function PantryMatches({ householdId, today, matches }: {
  householdId: string;
  /** Warsaw calendar day of the request. */
  today: string;
  matches: readonly RecipeMatch<RecipeWithIngredients>[];
}) {
  return (
    <ul className="pantry-match-list" aria-label="Przepisy z tego, co mam">
      {matches.map(({ recipe, needed, available, missing, expiring }) => {
        const headingId = `pantry-match-${recipe.id}`;
        return (
          <li key={recipe.id}>
            <article className="panel pantry-match-card" aria-labelledby={headingId}>
              <h2 id={headingId} className="pantry-match-title">
                <Link href={`/przepisy/${recipe.id}`}>{recipe.title}</Link>
              </h2>
              <p className="pantry-match-meta">
                <span>{servingsLabel(recipe.servings)}</span>
                {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
              </p>
              {/* A recipe of only usually-at-home products has nothing to count; "Masz wszystko" below says enough. */}
              {needed > 0 && (
                <p className="pantry-match-have" data-complete={available === needed || undefined}>
                  <strong>{pantryCoverageLabel(available, needed)}</strong>
                  <span className="pantry-match-meter" aria-hidden="true">
                    <span style={{ inlineSize: `${Math.round((available / needed) * 100)}%` }} />
                  </span>
                </p>
              )}
              {expiring.length > 0 && (
                <p className="pantry-match-uses">
                  <span className="pantry-match-label">Zużyje:</span>{" "}
                  {expiring.map((use, index) => (
                    <span key={use.key} data-tone={expiryTone(use.status)}>
                      <span className="pantry-match-use">
                        <span className="pantry-expiring-mark" aria-hidden="true" />
                        {use.name} — <span className="pantry-match-when">{expiryPhrase(use.expiresOn, today)}</span>
                      </span>
                      {index < expiring.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </p>
              )}
              {missing.length > 0 ? (
                <p className="pantry-match-missing">
                  <span className="pantry-match-label">Brakuje:</span> {missing.map(({ name }) => name).join(", ")}
                </p>
              ) : (
                <p className="pantry-match-missing">Masz wszystko, czego trzeba.</p>
              )}
              <div className="pantry-match-actions">
                <Link className="secondary" href={`/przepisy/${recipe.id}`} aria-label={`Otwórz przepis: ${recipe.title}`}>
                  Otwórz przepis
                </Link>
                {missing.length > 0 && (
                  <AddToListSheet recipeId={recipe.id} householdId={householdId} servings={recipe.servings}
                    label="Dodaj braki do listy zakupów"
                    selectedIds={missing.flatMap(({ ingredientIds }) => ingredientIds)}
                    ingredients={recipe.ingredients.map(({ id, name, shoppingName, quantity, unit, note, usuallyAtHome }) => ({
                      id, name, shoppingName, quantity, unit, note, usuallyAtHome,
                    }))} />
                )}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
