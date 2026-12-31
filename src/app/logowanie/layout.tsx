import type { ReactNode } from "react";
import { Wordmark } from "../_brand/wordmark";

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <main className="login-screen">
      <section className="login-panel">
        <p><Wordmark /></p>
        {children}
      </section>
    </main>
  );
}
