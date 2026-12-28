import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { user } from "../../db/auth-schema";
import { authDb } from "../../lib/auth";
import { isInstanceAdmin } from "../../lib/registration";
import type { Actor } from "./app-invitations";

/**
 * The right to start a household (`mayCreateHousehold`), given and taken back by an instance administrator. It concerns
 * new households only: whoever loses it stays the owner of the ones they have and can still invite to them.
 */
export type Founder = { email: string; name: string };
export type RightResult = { ok: true; email: string; changed: boolean } | { ok: false; reason: "forbidden" | "invalid" | "missing" };

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** Accounts with the right, by name; undefined for anyone but an administrator. Administrators have it anyway and are left out. */
export async function listFounders(actor: Actor): Promise<Founder[] | undefined> {
  if (!isInstanceAdmin(actor)) return undefined;
  const rows = await authDb.select({ email: user.email, name: user.name, emailVerified: user.emailVerified }).from(user)
    .where(eq(user.canCreateHouseholds, true)).orderBy(asc(user.name), asc(user.email));
  return rows.filter((row) => !isInstanceAdmin(row)).map(({ email, name }) => ({ email, name }));
}

/** `changed: false`: it was so already. An address without an account is said plainly, as for the invitations. */
export async function setFounder(actor: Actor, emailInput: unknown, allowed: boolean): Promise<RightResult> {
  if (!isInstanceAdmin(actor)) return { ok: false, reason: "forbidden" };
  const email = emailSchema.safeParse(emailInput);
  if (!email.success) return { ok: false, reason: "invalid" };
  const changed = await authDb.update(user).set({ canCreateHouseholds: allowed })
    .where(and(eq(user.email, email.data), eq(user.canCreateHouseholds, !allowed))).returning({ id: user.id });
  if (changed.length > 0) return { ok: true, email: email.data, changed: true };
  const [existing] = await authDb.select({ id: user.id }).from(user).where(eq(user.email, email.data));
  return existing ? { ok: true, email: email.data, changed: false } : { ok: false, reason: "missing" };
}
