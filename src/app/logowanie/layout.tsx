import type { ReactNode } from "react";

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <main className="login-screen">
      <section className="login-panel">
        <p className="wordmark">Life OS</p>
        {children}
      </section>
    </main>
  );
}
