"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "首頁", match: (p: string) => p === "/", icon: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /> },
  {
    href: "/sessions",
    label: "場次",
    match: (p: string) => p.startsWith("/sessions"),
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </>
    ),
  },
  {
    href: "/groups",
    label: "我的團",
    match: (p: string) => p.startsWith("/groups") || p.startsWith("/join"),
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M15 14.6c2.8-.4 5.4 1.1 6.3 5.4" />
      </>
    ),
  },
  {
    href: "/me",
    label: "我的",
    match: (p: string) => p.startsWith("/me") || p.startsWith("/notifications") || p.startsWith("/admin"),
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1-4.4 4.2-6.5 8-6.5s7 2.1 8 6.5" />
      </>
    ),
  },
];

// 這些頁面不顯示底部選單
const HIDDEN = [/^\/(login|signup|verify-email|forgot-password|reset-password|onboarding|legal)/, /^\/sessions\/[^/]+\/board/];

export default function BottomNav() {
  const pathname = usePathname();
  if (HIDDEN.some((r) => r.test(pathname))) return null;
  return (
    <nav className="bottom-nav" aria-label="主選單">
      {TABS.map((t) => {
        const active = t.match(pathname);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {t.icon}
            </svg>
            {/* 手機只顯示目前分頁的文字；寬螢幕（側邊選單）全部顯示 */}
            <span className={active ? undefined : "nav-label"}>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
