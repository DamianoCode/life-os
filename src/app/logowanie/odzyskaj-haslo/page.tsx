import { invitationIdSchema } from "@/modules/households/invitation-link";
import { recoveryPaths } from "../recovery-paths";
import { RequestResetForm } from "./request-reset-form";

export const metadata = { title: "Odzyskaj dostęp · Life OS" };

export default async function RequestResetPage({ searchParams }: {
  searchParams: Promise<{ zaproszenie?: string | string[] }>;
}) {
  const invite = invitationIdSchema.safeParse((await searchParams).zaproszenie);
  const paths = recoveryPaths(invite.data);
  return <RequestResetForm loginPath={paths.login} resetPath={paths.reset} />;
}
