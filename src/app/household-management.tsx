import { isAPIError } from "better-auth/api";
import { auth } from "@/lib/auth";
import { HouseholdTargetForm, InviteHouseholdForm } from "./household-member-forms";

export async function HouseholdManagement({ householdId, headers }: { householdId: string; headers: Headers }) {
  const query = { organizationId: householdId };
  try {
    const { role } = await auth.api.getActiveMemberRole({ headers, query });
    if (!role.split(",").includes("owner")) return null;

    const [{ members }, invitations] = await Promise.all([
      auth.api.listMembers({ headers, query }),
      auth.api.listInvitations({ headers, query }),
    ]);
    const pending = invitations.filter((invite) => invite.status === "pending" && new Date(invite.expiresAt) > new Date());

    return (
      <details className="household-form household-management">
        <summary>Domownicy i zaproszenia</summary>
        <InviteHouseholdForm householdId={householdId} />

        <h2>Domownicy</h2>
        <ul className="membership-list">
          {members.map(({ id, role, user }) => (
            <li key={id}>
              <p>{user.name} <span>{role.split(",").includes("owner") ? "· właściciel" : ""}</span></p>
              <p className="membership-email">{user.email}</p>
              {role === "member" && <HouseholdTargetForm kind="remove" householdId={householdId} id={id} label={user.name} />}
            </li>
          ))}
        </ul>

        {pending.length > 0 && (
          <>
            <h2>Oczekujące zaproszenia</h2>
            <ul className="membership-list">
              {pending.map(({ id, email }) => (
                <li key={id}>
                  <p>{email}</p>
                  <HouseholdTargetForm kind="cancel" householdId={householdId} id={id} label={email} />
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
    );
  } catch (error) {
    if (isAPIError(error) && [400, 401, 403].includes(error.statusCode)) return null;
    throw error;
  }
}
