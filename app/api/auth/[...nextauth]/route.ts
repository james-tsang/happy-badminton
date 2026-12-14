import { NextRequest } from "next/server";
import { handlers } from "@/auth";

/**
 * Next.js 開發模式下 req.url 的主機一律是 localhost，
 * 用手機或其他電腦以區網 IP 連進來時，登入後會被導回 localhost。
 * 沒設定 AUTH_URL 時，改用瀏覽器實際連線的主機。
 */
function withRequestHost(req: NextRequest): NextRequest {
  if (process.env.AUTH_URL) return req;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return req;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  return new NextRequest(new URL(`${req.nextUrl.pathname}${req.nextUrl.search}`, `${proto}://${host}`), req);
}

export const GET = (req: NextRequest) => handlers.GET(withRequestHost(req));
export const POST = (req: NextRequest) => handlers.POST(withRequestHost(req));
