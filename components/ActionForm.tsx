"use client";

import { useActionState } from "react";

type State = { error?: string; ok?: string } | null | undefined;

/** 包一層 useActionState，統一顯示錯誤／成功訊息 */
export default function ActionForm({
  action,
  children,
  className = "card",
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      {state?.error && (
        <p className="notice warn" role="alert">
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p className="notice ok" role="status">
          {state.ok}
        </p>
      )}
      {children}
    </form>
  );
}
