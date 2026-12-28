/** Which steps a review has and where it goes on. Pure. */
import { reviewSteps, type ReviewStep } from "./vocabulary";

/** What there is to go through. */
export type ReviewFacts = {
  household: boolean;
  /** Something of the past week: tasks done, money spent, tasks overdue. */
  past: boolean;
  /** Recipes to propose from, or dishes already planned for the week. */
  meals: boolean;
  /** Dishes to shop for, or a shopping list or a pantry in use. */
  shopping: boolean;
};

/**
 * The steps that make sense for this home, plus the ones somebody has gone through already (`gone`) and the one being
 * looked at, so nothing disappears from under one's hands once its last item is dealt with.
 */
export function stepsFor(facts: ReviewFacts, gone: readonly ReviewStep[] = [], current?: ReviewStep): ReviewStep[] {
  const useful: Record<ReviewStep, boolean> = {
    miniony: facts.past, tydzien: true, jadlospis: facts.household && facts.meals, zakupy: facts.household && facts.shopping, podsumowanie: true,
  };
  const possible = (step: ReviewStep) => facts.household || (step !== "jadlospis" && step !== "zakupy");
  return reviewSteps.filter((step) => possible(step) && (useful[step] || gone.includes(step) || step === current));
}

/** Where to go on: the first step nobody has gone through; a finished review opens on its summary. */
export function resumeStep(steps: readonly ReviewStep[], gone: readonly ReviewStep[], finished: boolean): ReviewStep {
  return finished ? "podsumowanie" : steps.find((step) => !gone.includes(step)) ?? "podsumowanie";
}

export const nextStep = (steps: readonly ReviewStep[], step: ReviewStep): ReviewStep => steps[steps.indexOf(step) + 1] ?? "podsumowanie";
export const previousStep = (steps: readonly ReviewStep[], step: ReviewStep): ReviewStep | null => steps[steps.indexOf(step) - 1] ?? null;

export const isReviewStep = (value: unknown): value is ReviewStep => reviewSteps.some((step) => step === value);
