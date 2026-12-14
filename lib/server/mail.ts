import "server-only";

/** 寄信；沒設定 RESEND_API_KEY 時只印在 server log（開發用） */
export async function sendMail(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.info(`[mail] to=${to} subject=${subject}\n${text}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, text }),
  });
  if (!res.ok) console.error("[mail] send failed", res.status, await res.text());
}

export function appUrl(path: string) {
  return new URL(path, process.env.AUTH_URL ?? "http://localhost:3000").toString();
}
