import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-screen">
      <section className="auth-intro">
        <div className="brand">
          <span className="brand-mark">PD</span>Procurement Desk
        </div>
        <h1>
          Public opportunities.
          <br />A shared perspective.
        </h1>
        <p>
          A private workspace for your agency to discover software projects,
          inspect the source, and decide what to pursue together.
        </p>
      </section>
      <section className="auth-form">{children}</section>
    </main>
  );
}
