"use client";

import { useState } from "react";

export default function CopyButton({ text, label = "複製" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn small secondary"
      onClick={async () => {
        const url = text.startsWith("/") ? `${location.origin}${text}` : text;
        if (navigator.share && /Mobi/.test(navigator.userAgent)) {
          await navigator.share({ url }).catch(() => {});
          return;
        }
        await navigator.clipboard.writeText(url);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "已複製" : label}
    </button>
  );
}
