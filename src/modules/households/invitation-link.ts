import { z } from "zod";

export const invitationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export function invitationPath(id: string) {
  return `/zaproszenie/${encodeURIComponent(id)}`;
}

export function invitationLoginPath(id: string) {
  return `/logowanie?zaproszenie=${encodeURIComponent(id)}`;
}
