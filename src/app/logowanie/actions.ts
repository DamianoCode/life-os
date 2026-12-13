"use server";

import { after } from "next/server";
import { z } from "zod";
import { registrationPolicy } from "@/lib/registration";
import { sendStartLink, signUpWithProof, startLinkWanted, type SignUpInput, type SignUpResult } from "@/modules/registration/service";

/** Creates the account; the form signs in with the same password afterwards. */
export async function signUpAction(input: SignUpInput): Promise<SignUpResult> {
  return signUpWithProof(input);
}

/**
 * Same answer for every well-formed address. Only an address on the start list, within its rate limit, gets an e-mail,
 * sent after the response; whether it already has an account is checked there too.
 */
export async function requestStartLinkAction(email: unknown): Promise<{ ok: boolean }> {
  const parsed = z.string().trim().toLowerCase().pipe(z.email().max(254)).safeParse(email);
  if (!parsed.success) return { ok: false };
  if (registrationPolicy().allowList.size > 0 && startLinkWanted(parsed.data)) {
    after(() => sendStartLink(parsed.data).catch(() => console.error("[auth] Start link e-mail delivery failed")));
  }
  return { ok: true };
}
