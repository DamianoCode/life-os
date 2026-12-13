import { expect, type Page } from "@playwright/test";

/** The sign-up form from an invitation link shows the invited address read-only; elsewhere it is typed in. */
export async function fillSignupEmail(page: Page, email: string) {
  const field = page.getByLabel("Adres e-mail");
  if (await field.isEditable()) await field.fill(email);
  else await expect(field).toHaveValue(email);
}

/** The invitation page an invitation e-mail leads to after sign-in (the mail links to the login page with the secret). */
export function invitationPage(mailUrl: string) {
  const url = new URL(mailUrl);
  return new URL(`/zaproszenie/${url.searchParams.get("zaproszenie")}`, url).href;
}
