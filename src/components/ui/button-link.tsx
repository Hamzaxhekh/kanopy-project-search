import Link from "next/link";
import type { ComponentProps } from "react";

export function ButtonLink({
  className = "",
  ...props
}: ComponentProps<typeof Link>) {
  return (
    <Link
      className={`inline-flex min-h-12 items-center justify-center rounded-lg bg-accent px-5 py-3 font-semibold text-surface underline-offset-4 hover:underline ${className}`}
      {...props}
    />
  );
}
