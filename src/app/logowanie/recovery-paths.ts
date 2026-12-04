import { invitationLoginPath } from "@/modules/households/invitation-link";

export function recoveryPaths(invitationId?: string) {
  const query = invitationId ? `?zaproszenie=${encodeURIComponent(invitationId)}` : "";
  return {
    login: invitationId ? invitationLoginPath(invitationId) : "/logowanie",
    request: `/logowanie/odzyskaj-haslo${query}`,
    reset: `/logowanie/nowe-haslo${query}`,
  };
}
