import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { forgotPasswordAction } from "@/app/actions/auth";

export default function ForgotPasswordPage() {
  return (
    <>
      <h2>Reset your password</h2>
      <p>Enter the email address associated with your invited account.</p>
      <ActionForm
        action={forgotPasswordAction}
        submit="Send reset instructions"
      >
        <label>
          Email address
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            maxLength={254}
          />
        </label>
      </ActionForm>
      <Link href="/login">Return to sign in</Link>
    </>
  );
}
