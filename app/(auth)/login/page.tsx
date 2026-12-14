import Link from "next/link";
import { devLoginEnabled, oauthProviders } from "@/auth";
import SubmitButton from "@/components/SubmitButton";
import { PROVIDER_LABEL } from "@/lib/server/accounts";
import { devLogin, oauthLogin, passwordLogin } from "../actions";

export const metadata = { title: "登入" };

const ERRORS: Record<string, string> = {
  email_exists: "這個 Email 已經有帳號了。請先用原本的方式登入，再到「我的 → 登入方式」綁定這個登入方式。",
  credentials: "Email 或密碼不正確",
  email_not_verified: "Email 還沒驗證，請到信箱點驗證連結。",
  OAuthAccountNotLinked: "這個登入方式已綁定其他帳號",
  AccessDenied: "登入被拒絕",
  Configuration: "登入設定有問題，請稍後再試",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const next = sp.next ?? "/";
  const error = sp.error ? (ERRORS[sp.error] ?? "登入失敗，請再試一次") : null;

  return (
    <main className="page no-nav" style={{ paddingTop: 48 }}>
      <div className="stack" style={{ alignItems: "center", textAlign: "center", gap: 8 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={88} height={88} />
        <h1>黑皮羽球</h1>
        <p className="muted">開團、報名、排點，一次搞定</p>
      </div>

      {sp.reset && <p className="notice ok">密碼已重設，請重新登入</p>}
      {error && (
        <div className="notice warn" role="alert">
          {error}
          {sp.error === "email_not_verified" && (
            <p style={{ marginTop: 6 }}>
              <Link href="/verify-email">重寄驗證信</Link>
            </p>
          )}
        </div>
      )}

      <div className="stack">
        {oauthProviders.map((p) => (
          <form key={p} action={oauthLogin}>
            <input type="hidden" name="provider" value={p} />
            <input type="hidden" name="next" value={next} />
            <SubmitButton className="btn block secondary">用 {PROVIDER_LABEL[p]} 登入</SubmitButton>
          </form>
        ))}
      </div>

      <form action={passwordLogin} className="card">
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" autoComplete="email" required />
        </label>
        <label className="field">
          <span>密碼</span>
          <input className="input" type="password" name="password" autoComplete="current-password" required />
        </label>
        <SubmitButton className="btn block">登入</SubmitButton>
        <div className="spread small">
          <Link href="/forgot-password">忘記密碼</Link>
          <Link href="/signup">用 Email 註冊</Link>
        </div>
      </form>

      {devLoginEnabled && (
        <form action={devLogin} className="card soft">
          <input type="hidden" name="next" value={next} />
          <label className="field">
            <span>開發者登入</span>
            <span className="hint">只在開發環境出現。輸入暱稱即登入，同名就是同一人。</span>
            <input className="input" name="name" placeholder="例如：小明" required />
          </label>
          <SubmitButton className="btn block secondary">進入</SubmitButton>
        </form>
      )}

      <p className="small muted" style={{ textAlign: "center" }}>
        登入即表示你同意<Link href="/legal/privacy">隱私權政策</Link>與<Link href="/legal/terms">使用條款</Link>
      </p>
    </main>
  );
}
