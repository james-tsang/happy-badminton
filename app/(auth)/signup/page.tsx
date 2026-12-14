"use client";

import Link from "next/link";
import { useActionState } from "react";
import SubmitButton from "@/components/SubmitButton";
import { signup } from "../actions";

export default function SignupPage() {
  const [state, action] = useActionState(signup, null);
  return (
    <main className="page no-nav">
      <Link href="/login" className="back">
        ‹ 返回登入
      </Link>
      <h1>用 Email 註冊</h1>
      <form action={action} className="card">
        {state?.error && (
          <p className="notice warn" role="alert">
            {state.error}
          </p>
        )}
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" autoComplete="email" required />
        </label>
        <label className="field">
          <span>密碼</span>
          <span className="hint">至少 8 個字元</span>
          <input className="input" type="password" name="password" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="check">
          <input type="checkbox" name="agree" required />
          <span className="small">
            我同意<Link href="/legal/privacy">隱私權政策</Link>與<Link href="/legal/terms">使用條款</Link>
          </span>
        </label>
        <SubmitButton className="btn block">註冊並寄驗證信</SubmitButton>
      </form>
    </main>
  );
}
