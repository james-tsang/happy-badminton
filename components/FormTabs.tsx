"use client";

import { useEffect, useRef, useState } from "react";

export type FormTab = { id: string; label: string; content: React.ReactNode };

/**
 * 長表單分頁：上方（寬螢幕在左側）分頁列固定不動，不用一直捲。
 * 所有分頁都留在同一個 <form> 裡（只是隱藏），一次送出。
 * 必填沒填時自動切到那一頁並標出欄位。
 */
export default function FormTabs({ tabs, footer }: { tabs: FormTab[]; footer: React.ReactNode }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const index = tabs.findIndex((t) => t.id === active);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let handled = false;
    // invalid 事件不會冒泡，用 capture 在外層接
    const onInvalid = (e: Event) => {
      const panel = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
      const id = panel?.dataset.tab;
      if (!id) return;
      setInvalid((s) => new Set(s).add(id));
      if (handled) return;
      handled = true;
      setActive(id);
      setTimeout(() => {
        handled = false;
        (e.target as HTMLInputElement).reportValidity?.();
      }, 0);
    };
    // 改了欄位就把那一頁的警示拿掉（送出時會重新檢查）
    const onInput = (e: Event) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]")?.dataset.tab;
      if (id) setInvalid((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : s));
    };
    el.addEventListener("invalid", onInvalid, true);
    el.addEventListener("input", onInput, true);
    return () => {
      el.removeEventListener("invalid", onInvalid, true);
      el.removeEventListener("input", onInput, true);
    };
  }, []);

  function go(id: string) {
    setActive(id);
    root.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <div className="form-tabs" ref={root}>
      <div className="form-tabs-bar" role="tablist" aria-label="表單分頁">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === active}
            className={invalid.has(t.id) ? "has-error" : undefined}
            onClick={() => go(t.id)}
          >
            <span className="step">{i + 1}</span>
            {t.label}
            {invalid.has(t.id) && <span className="sr-only">（有欄位要修正）</span>}
          </button>
        ))}
      </div>
      <div className="form-tabs-body">
        {tabs.map((t) => (
          <section key={t.id} data-tab={t.id} role="tabpanel" hidden={t.id !== active} className="card stack">
            <h2>{t.label}</h2>
            {t.content}
          </section>
        ))}
        <div className="form-tabs-footer">
          <button type="button" className="btn secondary" disabled={index <= 0} onClick={() => go(tabs[index - 1].id)}>
            上一頁
          </button>
          {index < tabs.length - 1 && (
            <button type="button" className="btn secondary" onClick={() => go(tabs[index + 1].id)}>
              下一頁
            </button>
          )}
          <div className="grow" />
          {footer}
        </div>
      </div>
    </div>
  );
}
