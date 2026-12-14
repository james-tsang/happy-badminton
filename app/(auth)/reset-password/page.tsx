"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import SubmitButton from "@/components/SubmitButton";
import { resetPassword } from "../actions";

function Form() {
  const token = useSearchParams().get("token") ?? "";
  const [state, action] = useActionState(resetPassword, null);
  return (
    <form action={action} className="card">
      {state?.error && <p className="notice warn">{state.error}</p>}
      <input type="hidden" name="token" value={token} />
      <label className="field">
        <span>新密碼</span>
        <input className="input" type="password" name="password" minLength={8} autoComplete="new-password" required />
      </label>
      <SubmitButton className="btn block">設定新密碼</SubmitButton>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="page no-nav">
      <h1>重設密碼</h1>
      <Suspense>
        <Form />
      </Suspense>
    </main>
  );
}
