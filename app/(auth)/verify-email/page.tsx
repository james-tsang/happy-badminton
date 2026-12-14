import Link from "next/link";
import SubmitButton from "@/components/SubmitButton";
import { resendVerification, verifyEmail } from "../actions";

export const metadata = { title: "驗證 Email" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string; sent?: string }> }) {
  const { token, sent } = await searchParams;
  if (token) {
    const ok = await verifyEmail(token);
    return (
      <main className="page no-nav">
        <h1>{ok ? "驗證完成" : "連結已失效"}</h1>
        <p className="muted">{ok ? "現在可以用 Email 和密碼登入了。" : "請重新寄一封驗證信。"}</p>
        <Link href="/login" className="btn">
          前往登入
        </Link>
      </main>
    );
  }
  return (
    <main className="page no-nav">
      <Link href="/login" className="back">
        ‹ 返回登入
      </Link>
      <h1>請到信箱收驗證信</h1>
      {sent && <p className="muted">已寄到 {sent}。沒收到的話可以檢查垃圾信件匣，或重寄一次。</p>}
      <form action={resendVerification} className="card">
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" defaultValue={sent} required />
        </label>
        <SubmitButton className="btn block secondary">重寄驗證信</SubmitButton>
      </form>
    </main>
  );
}
