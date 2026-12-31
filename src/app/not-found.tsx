import { ButtonLink } from "@/components/ui/button-link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-6 py-24">
      <h1 className="text-4xl font-semibold">Page not found</h1>
      <p className="mt-4 mb-8 text-muted">
        Check the address or return to the home page.
      </p>
      <ButtonLink href="/">Return home</ButtonLink>
    </main>
  );
}
