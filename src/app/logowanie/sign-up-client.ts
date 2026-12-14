import { authClient } from "@/lib/auth-client";
import type { SignUpResult } from "@/modules/registration/service";

const messages: Record<Exclude<SignUpResult, { ok: true }>["reason"], string> = {
  denied: "Nie można założyć konta. Konto zakłada się z linku w zaproszeniu od domownika, a link może być już nieaktualny.",
  exists: "Konto na ten adres już istnieje. Zaloguj się albo ustaw hasło przez „Nie pamiętam hasła”.",
  password: "Hasło musi mieć od 12 do 128 znaków.",
  invalid: "Sprawdź dane i spróbuj ponownie.",
};

/** After the server created the account: sign in with the same password and go on. Returns an error message or nothing. */
export async function finishSignUp(result: SignUpResult, password: string, returnTo: string) {
  if (!result.ok) return messages[result.reason];
  const { error } = await authClient.signIn.email({ email: result.email, password });
  if (error) return "Konto utworzono, ale logowanie się nie udało. Zaloguj się.";
  window.location.assign(returnTo);
  return undefined;
}
