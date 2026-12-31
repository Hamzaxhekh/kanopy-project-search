"use client";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto max-w-xl px-6 py-24">
      <h1 className="text-4xl font-semibold">This page could not load</h1>
      <p className="mt-4 mb-8 text-muted">
        Try again. If the problem continues, return later.
      </p>
      <button
        type="button"
        onClick={reset}
        className="min-h-12 rounded-lg bg-accent px-5 py-3 font-semibold text-surface"
      >
        Try again
      </button>
    </main>
  );
}
