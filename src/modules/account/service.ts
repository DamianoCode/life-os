import { isAPIError } from "better-auth/api";
import { and, desc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { session as sessions } from "../../db/auth-schema";
import { auth, authDb } from "../../lib/auth";
import { sendPasswordChangedMail, type PasswordChanged } from "../../lib/password-mail";
import { createRateLimiter } from "../../lib/rate-limit";
import { disableCalendarFeed, getCalendarFeedStatus } from "../calendar/feed/service";
import { deviceName } from "./device-name";

const nameSchema = z.string().trim().min(1).max(64);
const minute = 60_000;

/** Every attempt counts, also a successful one. Kept in process memory like the app's other limits. */
export const passwordAttemptLimits = [{ max: 5, windowMs: 15 * minute }, { max: 20, windowMs: 24 * 60 * minute }];
const passwordAttempts = createRateLimiter(passwordAttemptLimits);

export type AccountUser = { id: string; email: string };

/** Changes the name the household sees; `false` when it is empty or too long. */
export async function changeName(headers: Headers, value: unknown): Promise<boolean> {
  const name = nameSchema.safeParse(value);
  if (!name.success) return false;
  await auth.api.updateUser({ headers, body: { name: name.data } });
  return true;
}

export type PasswordChange = { current: unknown; next: unknown; confirmation: unknown; revokeOthers: boolean; disableCalendar?: boolean };
export type PasswordChangeResult =
  | { ok: true; /** Better Auth's `Set-Cookie`: with `revokeOthers` this device gets a new session too. */ headers: Headers; calendar: CalendarLink }
  | { ok: false; reason: "length" | "mismatch" | "same" | "wrong" | "signed-out" }
  | { ok: false; reason: "limit"; retryAfterMs: number };

/**
 * Better Auth verifies the current password, writes the new one and (with `revokeOthers`) ends every session in one
 * transaction. Its own rate limits cover HTTP requests only, not `auth.api`, so the attempts are counted here, per account.
 */
export async function changePassword(headers: Headers, user: AccountUser, input: PasswordChange): Promise<PasswordChangeResult> {
  const next = z.string().min(12).max(128).safeParse(input.next);
  if (!next.success) return { ok: false, reason: "length" };
  if (input.confirmation !== next.data) return { ok: false, reason: "mismatch" };
  if (input.current === next.data) return { ok: false, reason: "same" };
  const current = z.string().min(1).max(128).safeParse(input.current);
  if (!current.success) return { ok: false, reason: "wrong" };

  const attempt = passwordAttempts.take(user.id);
  if (!attempt.allowed) return { ok: false, reason: "limit", retryAfterMs: attempt.retryAfterMs };

  let result;
  try {
    result = await auth.api.changePassword({
      headers, returnHeaders: true,
      body: { currentPassword: current.data, newPassword: next.data, revokeOtherSessions: input.revokeOthers },
    });
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const code = (error.body as { code?: string } | undefined)?.code;
    if (code === "INVALID_PASSWORD") return { ok: false, reason: "wrong" };
    if (error.statusCode === 401) return { ok: false, reason: "signed-out" };
    throw error;
  }
  const calendar = input.disableCalendar ? await endCalendarLink(user.id) : await calendarLink(user.id);
  sendPasswordChangedMail(user.email, { way: "account", calendar });
  return { ok: true, headers: result.headers, calendar };
}

export type CalendarLink = PasswordChanged["calendar"];

const calendarLink = async (userId: string): Promise<CalendarLink> => await getCalendarFeedStatus(userId) ? "active" : "none";

/**
 * "Wyłącz też link kalendarza". `"active"`: it could not be disabled. Not an exception, because what it goes with (the new
 * password, the ended sessions) is already done and the person has to be told both.
 */
export async function endCalendarLink(userId: string): Promise<CalendarLink> {
  try {
    return await disableCalendarFeed(userId) ? "disabled" : "none";
  } catch {
    console.error("[account] Calendar link was not disabled");
    return "active";
  }
}

export type Device = { id: string; name: string; current: boolean; signedInAt: Date; lastActiveAt: Date };

const activeSessionsOf = (userId: string) => and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date()));

/**
 * The person's active sessions, this device first, without tokens. Read from the table, because Better Auth's
 * `listSessions` refuses a session older than a day (`freshAge`) and returns the tokens.
 * `updatedAt` moves at most once a day (`updateAge`), so the last activity is a day, not an hour.
 */
export async function listDevices(userId: string, currentSessionId: string): Promise<Device[]> {
  const rows = await authDb.select({
    id: sessions.id, userAgent: sessions.userAgent, signedInAt: sessions.createdAt, lastActiveAt: sessions.updatedAt,
  }).from(sessions).where(activeSessionsOf(userId)).orderBy(desc(sessions.updatedAt), desc(sessions.id));
  return rows
    .map(({ userAgent, ...row }) => ({ ...row, name: deviceName(userAgent), current: row.id === currentSessionId }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/**
 * Ends one session of the signed-in person, named by its id. Another person's session, an ended one and an unknown id
 * give the same `"gone"`; this device's own session is left to "Wyloguj" in the menu.
 */
export async function revokeDevice(
  headers: Headers, current: { userId: string; sessionId: string }, id: unknown,
): Promise<"revoked" | "gone" | "current"> {
  const sessionId = z.string().min(1).max(128).safeParse(id);
  if (!sessionId.success) return "gone";
  if (sessionId.data === current.sessionId) return "current";
  const [target] = await authDb.select({ token: sessions.token }).from(sessions)
    .where(and(eq(sessions.id, sessionId.data), activeSessionsOf(current.userId)));
  if (!target) return "gone";
  // Better Auth checks the owner once more before it deletes the session.
  const { status } = await auth.api.revokeSession({ headers, body: { token: target.token } });
  if (!status) throw new Error("Session was not revoked");
  return "revoked";
}

export async function revokeOtherDevices(headers: Headers) {
  await auth.api.revokeOtherSessions({ headers });
}
