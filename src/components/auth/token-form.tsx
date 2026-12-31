"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import {
  acceptInvitationAction,
  resetPasswordAction,
} from "@/app/actions/auth";
import { ActionForm } from "@/components/ui/action-form";

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
const getToken = () =>
  new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";

export function TokenForm({ invitation }: { invitation: boolean }) {
  const token = useSyncExternalStore(subscribe, getToken, () => "");
  return (
    <>
      <h2>{invitation ? "Accept your invitation" : "Choose a new password"}</h2>
      <p>
        {invitation
          ? "Set up the account your Super Admin invited. Your email address and role are already assigned."
          : "Choose a new password. Existing sessions will be signed out."}
      </p>
      {!token ? (
        <p className="notice">
          Open the complete link from your email. If it has expired, request a
          new one.
        </p>
      ) : (
        <ActionForm
          action={invitation ? acceptInvitationAction : resetPasswordAction}
          submit={invitation ? "Activate account" : "Save new password"}
        >
          <input type="hidden" name="token" value={token} />
          {invitation && (
            <label>
              Full name
              <input
                name="name"
                required
                minLength={2}
                maxLength={100}
                autoComplete="name"
              />
            </label>
          )}
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              aria-describedby="password-requirements"
            />
          </label>
          <p className="muted text-sm" id="password-requirements">
            Use at least 12 characters. A unique passphrase is recommended.
          </p>
        </ActionForm>
      )}
      <Link href="/login">Return to sign in</Link>
    </>
  );
}
