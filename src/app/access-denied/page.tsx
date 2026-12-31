import Link from "next/link";
export default function AccessDeniedPage() {
  return (
    <main className="mx-auto max-w-xl px-6 py-24">
      <h1>Access restricted</h1>
      <p className="my-6 muted">
        Your account does not have permission to view this page. Contact your
        Super Admin if access is required.
      </p>
      <Link className="button" href="/opportunities">
        Return to opportunities
      </Link>
    </main>
  );
}
