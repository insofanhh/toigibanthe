"use client";
import { useState } from "react";
import { useLoad, Button, Field, Notice } from "./app";
import { UserSheet } from "./user-sheet";
import { money, parseUTC } from "@/lib/domain";
import { Ticket, ChevronRight } from "lucide-react";
export function VoucherChoice({
  chefId,
  subtotal,
  value,
  onChange,
}: {
  chefId: string;
  subtotal: number;
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [typed, setTyped] = useState(value);
  const { data, error } = useLoad(open ? "vouchers" : null);
  return (
    <>
      <button
        type="button"
        className="user-row-button"
        onClick={() => {
          setTyped(value);
          setOpen(true);
        }}
      >
        <Ticket size={18} />
        <span>{value || "Mã giảm giá"}</span>
        <ChevronRight size={17} />
      </button>
      {open && (
        <UserSheet title="Mã giảm giá" onClose={() => setOpen(false)}>
          <div className="user-sheet-content form">
            <Field label="Nhập mã">
              <input
                name="voucher"
                value={typed}
                maxLength={30}
                onChange={(e) => setTyped(e.target.value.toUpperCase())}
              />
            </Field>
            <Button
              type="button"
              onClick={() => {
                onChange(typed.trim());
                setOpen(false);
              }}
            >
              Áp dụng mã
            </Button>
            {value && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                Bỏ mã đang dùng
              </button>
            )}
            {error && <Notice error>{error}</Notice>}
            {data?.vouchers
              .filter((v: any) => v.chef_id === chefId)
              .map((v: any) => {
                const enough = subtotal >= Number(v.min_subtotal);
                return (
                  <button
                    type="button"
                    className="user-voucher"
                    key={v.id}
                    disabled={!enough}
                    onClick={() => {
                      onChange(v.code);
                      setOpen(false);
                    }}
                  >
                    <strong>
                      {v.title} · Giảm {money(Number(v.discount_amount))}
                    </strong>
                    <span>
                      Đơn từ {money(Number(v.min_subtotal))} · Đến{" "}
                      {parseUTC(v.expires_at).toLocaleDateString("vi-VN")}
                    </span>
                    <small>
                      {enough
                        ? v.code
                        : "Thêm " +
                          money(Number(v.min_subtotal) - subtotal) +
                          " để dùng"}
                    </small>
                  </button>
                );
              })}
            {data && !data.vouchers.some((v: any) => v.chef_id === chefId) && (
              <p className="muted">Bếp chưa có mã phù hợp.</p>
            )}
          </div>
        </UserSheet>
      )}
    </>
  );
}
