"use client";

import { createContext, startTransition, useActionState, useEffect, useRef } from "react";

type State = { error?: string; ok?: string } | null | undefined;
type Wrapped = { result: State; n: number } | null;

/** 表單送出中（給 SubmitButton 用；不用 <form action> 時 useFormStatus 抓不到） */
export const FormPendingContext = createContext(false);

/**
 * 包一層 useActionState，統一顯示錯誤／成功訊息。
 *
 * 不用 <form action={...}>：React 19 會在 action 結束後自動清空表單，
 * 伺服器回傳錯誤（例如邀請碼打錯）時使用者填的東西會全部不見。
 * 這裡改成自己送出，只有成功才清空（跟原本成功時的行為一樣）。
 */
export default function ActionForm({
  action,
  children,
  className = "card",
  onInvalid,
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
  onInvalid?: React.FormEventHandler<HTMLFormElement>;
}) {
  const [state, run, pending] = useActionState(
    async (prev: Wrapped, fd: FormData): Promise<Wrapped> => ({ result: await action(prev?.result, fd), n: (prev?.n ?? 0) + 1 }),
    null,
  );
  const form = useRef<HTMLFormElement>(null);
  const result = state?.result;

  useEffect(() => {
    if (state && !state.result?.error) form.current?.reset();
  }, [state]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    let fd: FormData;
    try {
      fd = new FormData(e.currentTarget, submitter);
    } catch {
      fd = new FormData(e.currentTarget);
      if (submitter?.name) fd.append(submitter.name, submitter.value);
    }
    startTransition(() => run(fd));
  }

  return (
    <form ref={form} onSubmit={onSubmit} onInvalidCapture={onInvalid} className={className}>
      {result?.error && (
        <p className="notice warn" role="alert">
          {result.error}
        </p>
      )}
      {result?.ok && (
        <p className="notice ok" role="status">
          {result.ok}
        </p>
      )}
      <FormPendingContext.Provider value={pending}>{children}</FormPendingContext.Provider>
    </form>
  );
}
