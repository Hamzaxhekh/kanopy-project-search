import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { loginAction } from "@/app/actions/auth";
import { currentUser } from "@/server/auth/session";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (await currentUser()) redirect("/opportunities");
  const params = await searchParams;
  return (
    <>
      <h2>Welcome back</h2>
      <p>Sign in with your company-invited account.</p>
      {(params.activated === "1" || params.reset === "1") && (
        <p className="form-message success" role="status">
          Your password is ready. You can now sign in.
        </p>
      )}
      <ActionForm action={loginAction} submit="Sign in">
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
        </label>
      </ActionForm>
      <Link href="/forgot-password">Forgot your password?</Link>
      <p className="mt-8 text-sm">
        Access is by invitation only. Contact your Super Admin if you need an
        account.
      </p>
    </>
  );
}
