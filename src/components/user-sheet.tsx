"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { lockPageScroll } from "@/lib/page-scroll-lock";
export function UserSheet({
  title,
  children,
  onClose,
  busy = false,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId(),
    close = useRef(onClose),
    working = useRef(busy);
  close.current = onClose;
  working.current = busy;
  useEffect(() => {
    const el = ref.current,
      previous = document.activeElement as HTMLElement | null;
    if (!el) return;
    const unlock = lockPageScroll();
    el.showModal();
    return () => {
      el.close();
      unlock();
      previous?.isConnected && previous.focus({ preventScroll: true });
    };
  }, []);
  const dismiss = () => {
    if (!working.current) close.current();
  };
  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={ref}
      className={["user-sheet", className].filter(Boolean).join(" ")}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <header className="sheet-header">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Đóng"
          disabled={busy}
          onClick={dismiss}
        >
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>,
    document.body,
  );
}
