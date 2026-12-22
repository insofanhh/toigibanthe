"use client";
import { useEffect, useRef, useState } from "react";
import { ChefSheet } from "./chef-sheet";
import { Button, Notice } from "./app";
import { post, useApp } from "./providers";

// A previous close may still be moving browser history when another dialog opens.
let pendingBack: Promise<void> | null = null;
export function DeleteProductConfirm({
  product,
  onClose,
  onDeleted,
}: {
  product: { id: string; name: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { toast, refresh } = useApp();
  const locked = useRef(false),
    keep = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
    let active = true,
      pushed = false,
      popped = false;
    const token = crypto.randomUUID();
    const back = () => {
      popped = true;
      if (!locked.current) close.current();
    };
    void (async () => {
      if (pendingBack) await pendingBack;
      if (!active) return;
      history.pushState({ ...history.state, productDeleteConfirm: token }, "");
      pushed = true;
      window.addEventListener("popstate", back);
    })();
    return () => {
      active = false;
      window.removeEventListener("popstate", back);
      if (pushed && !popped && history.state?.productDeleteConfirm === token) {
        pendingBack = new Promise((resolve) => {
          window.addEventListener(
            "popstate",
            () => {
              pendingBack = null;
              resolve();
            },
            { once: true },
          );
        });
        history.back();
      }
    };
  }, []);
  async function remove() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await post("chef/products/" + product.id, {}, "DELETE");
      toast("Đã xóa " + product.name);
      refresh();
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <ChefSheet
      title={"Xóa “" + product.name + "”?"}
      onClose={() => {
        if (!locked.current) onClose();
      }}
    >
      <div className="form product-delete-confirm" aria-busy={busy}>
        <p>
          Món sẽ bị gỡ khỏi Kho món và tất cả các bữa. Bạn vẫn cần xử lý các đơn
          đã tạo, kể cả đơn chờ thanh toán và đơn đặt trước.
        </p>
        <p>
          Bạn không thể tự khôi phục món này. Nếu chỉ tạm ngừng bán, hãy chọn ẩn
          món.
        </p>
        <p className="muted small">Thay đổi chưa lưu sẽ bị bỏ khi xóa.</p>
        {error && (
          <Notice error>
            {error} Bạn có thể thử xóa lại để kiểm tra trạng thái.
          </Notice>
        )}
        <div className="actions">
          <button
            ref={keep}
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Giữ lại
          </button>
          <Button type="button" disabled={busy} onClick={() => void remove()}>
            {busy ? "Đang xóa…" : "Xóa món"}
          </Button>
        </div>
      </div>
    </ChefSheet>
  );
}
