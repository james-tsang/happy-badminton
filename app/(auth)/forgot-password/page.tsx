"use client";

import Link from "next/link";
import { useActionState } from "react";
import SubmitButton from "@/components/SubmitButton";
import { requestPasswordReset } from "../actions";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(requestPasswordReset, null);
  return (
    <main className="page no-nav">
      <Link href="/login" className="back">
        ‹ 返回登入
      </Link>
      <h1>忘記密碼</h1>
      {state?.done ? (
        <p className="notice ok">如果這個 Email 有註冊，重設密碼的連結已寄出（1 小時內有效）。</p>
      ) : (
        <form action={action} className="card">
          <label className="field">
            <span>註冊時用的 Email</span>
            <input className="input" type="email" name="email" required />
          </label>
          <SubmitButton className="btn block">寄重設連結</SubmitButton>
        </form>
      )}
    </main>
  );
}
