"use server";

import { after } from "next/server";
import { z } from "zod";
import { sendStartLink, signUpWithProof, takeStartLinkSlot, type SignUpInput, type SignUpResult } from "@/modules/registration/service";

/** Creates the account; the form signs in with the same password afterwards. */
export async function signUpAction(input: SignUpInput): Promise<SignUpResult> {
  return signUpWithProof(input);
}

/**
 * Same answer for every address. Whether the address is on the start list, already has an account or is
 * rate-limited decides only whether an e-mail goes out, after the response.
 */
export async function requestStartLinkAction(email: unknown): Promise<{ ok: boolean }> {
  const parsed = z.string().trim().toLowerCase().pipe(z.email().max(254)).safeParse(email);
  if (!parsed.success) return { ok: false };
  if (takeStartLinkSlot(parsed.data)) {
    after(() => sendStartLink(parsed.data).catch(() => console.error("[auth] Start link e-mail delivery failed")));
  }
  return { ok: true };
}
