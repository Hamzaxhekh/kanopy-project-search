"use client";

import { useActionState, type ReactNode } from "react";
import type { FormAction } from "@/types/actions";

export function ActionForm({
  action,
  children,
  submit,
  className = "",
  confirm,
}: {
  action: FormAction;
  children?: ReactNode;
  submit: string;
  className?: string;
  confirm?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, {
    success: false,
    message: "",
  });
  return (
    <form
      action={dispatch}
      className={`action-form ${className}`}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {children}
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Working…" : submit}
      </button>
      {state.message && (
        <p
          role={state.success ? "status" : "alert"}
          className={`form-message ${state.success ? "success" : "error"}`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
