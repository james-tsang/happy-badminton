"use client";

import { useContext } from "react";
import { useFormStatus } from "react-dom";
import { FormPendingContext } from "./ActionForm";

export default function SubmitButton({
  children,
  className = "btn",
  pendingText,
  confirm,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: string; confirm?: string }) {
  const status = useFormStatus();
  const actionPending = useContext(FormPendingContext);
  const pending = status.pending || actionPending;
  return (
    <button
      type="submit"
      className={className}
      disabled={pending || rest.disabled}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      {...rest}
    >
      {pending ? (pendingText ?? "處理中…") : children}
    </button>
  );
}
