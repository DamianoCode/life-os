import { isAPIError } from "better-auth/api";
import { auth } from "@/lib/auth";
import { listHouseholdPeople } from "@/modules/tasks/service";
import { HouseholdTargetForm, InviteHouseholdForm } from "./household-member-forms";
import { PersonBadge } from "./person";

/** Polish count noun: 1 osoba, 2–4 osoby, 5+ osób (12–14 osób). */
function personCount(count: number) {
  const ones = count % 10;
  const tens = count % 100;
  return `${count} ${count === 1 ? "osoba" : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? "osoby" : "osób"}`;
}

/**
 * "Domownicy i zaproszenia" for one household. Every member sees who lives there;
 * only the owner can invite, remove members and cancel pending invitations.
 */
export async function HouseholdManagement({ householdId, userId, headers }: { householdId: string; userId: string; headers: Headers }) {
  const query = { organizationId: householdId };
  try {
    const [{ role }, { members }, people] = await Promise.all([
      auth.api.getActiveMemberRole({ headers, query }),
      auth.api.listMembers({ headers, query }),
      listHouseholdPeople(userId, householdId),
    ]);
    const owner = role.split(",").includes("owner");
    const invitations = owner ? await auth.api.listInvitations({ headers, query }) : [];
    const pending = invitations.filter((invite) => invite.status === "pending" && new Date(invite.expiresAt) > new Date());
    const sorted = [...members].sort((a, b) => a.user.name.localeCompare(b.user.name, "pl") || a.userId.localeCompare(b.userId));

    return (
      <>
        <section className="panel household-members" aria-labelledby="household-members-heading">
          <div className="panel-heading">
            <h2 id="household-members-heading">Domownicy</h2>
            <span>{personCount(members.length)}</span>
          </div>
          <ul className="membership-list">
            {sorted.map(({ id, role: memberRole, user, userId: memberId }) => (
              <li key={id}>
                <PersonBadge people={people} userId={memberId} name={user.name} />
                <div>
                  <p>{user.name}
                    {memberId === userId && <span> · Ty</span>}
                    {memberRole.split(",").includes("owner") && <span> · właściciel</span>}
                  </p>
                  <p className="membership-email">{user.email}</p>
                </div>
                {owner && memberRole === "member" && <HouseholdTargetForm kind="remove" householdId={householdId} id={id} label={user.name} />}
              </li>
            ))}
          </ul>
          {!owner && <p className="household-note">Zapraszać i usuwać domowników może właściciel gospodarstwa.</p>}
        </section>

        {owner && (
          <section className="panel household-invites" aria-labelledby="household-invites-heading">
            <div className="panel-heading"><h2 id="household-invites-heading">Zaproś domownika</h2></div>
            <InviteHouseholdForm householdId={householdId} />
            {pending.length > 0 && (
              <>
                <h3>Oczekujące zaproszenia</h3>
                <ul className="membership-list">
                  {pending.map(({ id, email }) => (
                    <li key={id}>
                      <div><p>{email}</p></div>
                      <HouseholdTargetForm kind="cancel" householdId={householdId} id={id} label={email} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </>
    );
  } catch (error) {
    if (isAPIError(error) && [400, 401, 403].includes(error.statusCode)) {
      return <p className="panel empty-state">Nie udało się wczytać domowników tego gospodarstwa.</p>;
    }
    throw error;
  }
}
