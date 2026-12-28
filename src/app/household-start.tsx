import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { auth, mayCreateHousehold } from "@/lib/auth";

const allowed = cache((userId: string) => mayCreateHousehold({ id: userId }));
const signedInUser = cache(async () => (await auth.api.getSession({ headers: await headers() }))?.user.id);

/** Whether the signed-in person may start a household. Asked once per request, however many places show it. */
export async function mayStartHousehold(userId?: string): Promise<boolean> {
  const id = userId ?? await signedInUser();
  return id !== undefined && allowed(id);
}

/** Name of the link to `/gospodarstwo` for someone without a household: never a promise the server would refuse. */
export const householdStartLabel = async (userId?: string) => await mayStartHousehold(userId) ? "Utwórz gospodarstwo" : "Jak dołączyć do gospodarstwa";

/** What a module without a household says and where it leads. `then` ends the sentence: "a domownicy zobaczą…". */
export async function HouseholdStart({ then }: { then: string }) {
  return (
    <>
      <p>{await mayStartHousehold() ? "Utwórz gospodarstwo albo dołącz do istniejącego" : "Dołącz do gospodarstwa"}, {then}</p>
      <Link className="primary recipe-empty-action" href="/gospodarstwo">{await householdStartLabel()}</Link>
    </>
  );
}
