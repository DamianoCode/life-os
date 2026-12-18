import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { auth } from "@/lib/auth";
import { loginPath } from "@/lib/return-path";
import { ModuleIcon } from "../icons";

export type Household = { id: string; name: string };

/**
 * The signed-in user and their households (alphabetical), or a redirect to sign in. `returnTo`: the page to come
 * back to after signing in (one of `returnablePaths`).
 */
export async function recipeSession(returnTo?: string) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect(returnTo ? loginPath(returnTo) : "/logowanie");
  const households: Household[] = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  return { user: session.user, households };
}

export const recipesHref = (household?: Household) =>
  household ? `/przepisy?dom=${encodeURIComponent(household.id)}` : "/przepisy";

/** Recipes belong to a household; without one there is nothing to show yet. */
export function NoHouseholdNote() {
  return (
    <div className="panel recipe-empty">
      <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="przepisy" size={24} /></span>
      <h2>Przepisy są wspólne dla gospodarstwa</h2>
      <p>Utwórz gospodarstwo albo dołącz do istniejącego, a przepisy zobaczą wszyscy domownicy.</p>
      <Link className="primary recipe-empty-action" href="/gospodarstwo">Utwórz gospodarstwo</Link>
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="recipe-back" href={href}>
      <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m14.5 6-6 6 6 6" /></svg>
      {children}
    </Link>
  );
}
