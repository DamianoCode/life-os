import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/");

  return (
    <main className="login-screen">
      <section className="login-panel">
        <p className="wordmark">Life OS</p>
        <LoginForm />
      </section>
    </main>
  );
}
