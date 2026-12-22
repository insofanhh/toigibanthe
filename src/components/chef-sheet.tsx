"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { lockPageScroll } from "@/lib/page-scroll-lock";

export function ChefSheet({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    titleId = useId(),
    close = useRef(onClose);
  close.current = onClose;
  const dismiss = () => {
    if (!dialog.current?.querySelector('[aria-busy="true"]')) close.current();
  };
  useEffect(() => {
    const el = dialog.current,
      previous = document.activeElement as HTMLElement | null;
    if (!el) return;
    const unlock = lockPageScroll();
    el.showModal();
    return () => {
      el.close();
      unlock();
      previous?.focus({ preventScroll: true });
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={dialog}
      className="chef-sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="chef-sheet-inner">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng"
            onClick={dismiss}
          >
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
