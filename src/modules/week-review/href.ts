import { weekOf } from "../meal-plan/week";
import type { ReviewStep } from "./vocabulary";

/** The review of the week starting on `monday`, at a step or where it was left. */
export function reviewHref({ householdId, week, step }: { householdId?: string; week?: string; step?: ReviewStep }): string {
  const params = new URLSearchParams();
  if (householdId) params.set("dom", householdId);
  if (week) params.set("tydzien", weekOf(week));
  if (step) params.set("krok", step);
  const query = params.toString();
  return query ? `/przeglad?${query}` : "/przeglad";
}
