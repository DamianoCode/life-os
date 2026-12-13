import { expect, type Page } from "@playwright/test";

/** The sign-up form from an invitation link shows the invited address read-only; elsewhere it is typed in. */
export async function fillSignupEmail(page: Page, email: string) {
  const field = page.getByLabel("Adres e-mail");
  if (await field.isEditable()) await field.fill(email);
  else await expect(field).toHaveValue(email);
}
