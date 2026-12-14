"use client";

import { useState } from "react";

/**
 * 複製到剪貼簿。navigator.clipboard 只在安全連線（https 或 localhost）才有，
 * 用區網 IP 連進來測試時沒有，改用舊的 execCommand 做法。
 */
async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 權限被拒，往下試舊做法
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export default function CopyButton({ text, label = "複製" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const url = () => (text.startsWith("/") ? `${location.origin}${text}` : text);

  async function onClick() {
    // 手機上優先用系統分享（可以直接傳到 LINE）
    if (navigator.share && /Mobi/.test(navigator.userAgent)) {
      try {
        await navigator.share({ url: url() });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    const ok = await copyText(url());
    if (!ok) window.prompt("請手動複製這個連結", url());
    setState(ok ? "done" : "failed");
    setTimeout(() => setState("idle"), 1500);
  }

  return (
    <button type="button" className="btn small secondary" onClick={onClick}>
      {state === "done" ? "已複製" : label}
    </button>
  );
}
