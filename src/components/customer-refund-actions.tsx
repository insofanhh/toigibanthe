"use client";
import { useEffect, useRef, useState } from "react";
import { CircleCheck, MessageCircle, ShieldCheck } from "lucide-react";
import { UserSheet } from "./user-sheet";
import { post, useApp } from "./providers";
import { money } from "@/lib/domain";
import {
  canConfirmRefund,
  customerRefundGroup,
  partialRefundValid,
  refundClosed,
  refundVersion,
  type RefundEntry,
} from "@/lib/customer-refund-ui";

export function CustomerReceiptControls({
  value,
  onChange,
  compact = false,
  openSignal,
  hideTrigger = false,
  onDismiss,
}: {
  value: RefundEntry;
  onChange: () => void;
  compact?: boolean;
  openSignal?: number;
  hideTrigger?: boolean;
  onDismiss?: () => void;
}) {
  const { user, toast, refresh } = useApp();
  const [mode, setMode] = useState<"receipt" | "dispute" | "help" | null>(null);
  const [base, setBase] = useState(value),
    [step, setStep] = useState(1),
    [choice, setChoice] = useState("");
  const [partial, setPartial] = useState(""),
    [note, setNote] = useState(""),
    [error, setError] = useState("");
  const [changed, setChanged] = useState(false),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    key = useRef(""),
    owner = useRef(user?.id);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (!mode || lock.current) return;
    if (owner.current !== user?.id) {
      setMode(null);
      return;
    }
    if (refundVersion(value) !== refundVersion(base)) {
      setBase(value);
      setStep(1);
      setChanged(true);
      setError("");
      key.current = crypto.randomUUID();
      if (refundClosed(value) && choice !== "FULL") setChoice("");
    }
  }, [mode, value, base, user?.id, busy, choice]);
  function open(next: NonNullable<typeof mode>) {
    owner.current = user?.id;
    setBase(value);
    setMode(next);
    setStep(1);
    setChoice("");
    setPartial("");
    setNote("");
    setError("");
    setChanged(false);
    key.current = crypto.randomUUID();
  }
  useEffect(() => {
    if (openSignal) open("receipt");
  }, [openSignal]);
  function closeSheet() {
    setMode(null);
    onDismiss?.();
  }
  const eligible =
    mode === "receipt"
      ? canConfirmRefund(base)
      : mode === "dispute"
        ? Boolean(
            base.receipt_eligible &&
            !base.disputed &&
            (refundClosed(base) || base.receipt_response === "FULL"),
          )
        : true;
  const canHelp = Boolean(
    value.due_at &&
    !value.help_at &&
    !value.escalated_at &&
    !refundClosed(value) &&
    value.receipt_response !== "FULL" &&
    (value.kind === "REFUND" || value.resolution_type === "REFUNDED"),
  );
  const enabled = value.refund_tracking_enabled !== 0;
  const showReceipt = enabled && canConfirmRefund(value);
  const showDispute =
    enabled &&
    value.receipt_eligible &&
    !value.disputed &&
    (refundClosed(value) || value.receipt_response === "FULL");
  return (
    <>
      {!hideTrigger && (
        <div
          className={
            compact ? "customer-refund-card-actions" : "customer-refund-actions"
          }
        >
          {showReceipt && (
            <button
              type="button"
              className="button customer-refund-primary"
              onClick={() => open("receipt")}
            >
              <CircleCheck size={16} />
              Xác nhận tiền hoàn
            </button>
          )}
          {!compact && showDispute && (
            <button
              type="button"
              className="text-button"
              onClick={() => open("dispute")}
            >
              <MessageCircle size={16} />
              {value.receipt_response === "FULL"
                ? "Báo nhầm"
                : "Yêu cầu kiểm tra lại"}
            </button>
          )}
          {!compact && enabled && canHelp && (
            <button
              type="button"
              className="text-button"
              onClick={() => open("help")}
            >
              <ShieldCheck size={16} />
              Nhờ hệ thống hỗ trợ
            </button>
          )}
        </div>
      )}
      {mode && (
        <UserSheet
          title={
            mode === "receipt"
              ? "Xác nhận tiền hoàn"
              : mode === "dispute"
                ? "Yêu cầu kiểm tra lại"
                : "Nhờ hệ thống hỗ trợ"
          }
          className="customer-refund-sheet"
          busy={busy}
          onClose={closeSheet}
        >
          <form
            className="form user-sheet-content"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current) return;
              setError("");
              if (refundVersion(latest.current) !== refundVersion(base)) {
                setBase(latest.current);
                setStep(1);
                setChanged(true);
                key.current = crypto.randomUUID();
                return;
              }
              if (!eligible) {
                setError(
                  "Yêu cầu vừa được cập nhật. Vui lòng kiểm tra tình trạng hiện tại.",
                );
                return;
              }
              if (mode === "receipt") {
                if (!choice) {
                  setError("Chọn tình trạng tiền bạn đã nhận.");
                  return;
                }
                if (choice !== "FULL" && refundClosed(base)) {
                  setError(
                    "Hồ sơ đã được duyệt. Dùng Yêu cầu kiểm tra lại nếu chưa nhận đủ tiền.",
                  );
                  return;
                }
                if (
                  choice === "PARTIAL" &&
                  !partialRefundValid(partial, Number(base.amount))
                ) {
                  setError(
                    "Số tiền đã nhận phải lớn hơn 0 và nhỏ hơn " +
                      money(Number(base.amount)) +
                      ".",
                  );
                  return;
                }
                if (step === 1) {
                  setStep(2);
                  setChanged(false);
                  return;
                }
              } else if (mode === "dispute" && note.trim().length < 5) {
                setError("Nhập lý do ít nhất 5 ký tự.");
                return;
              }
              lock.current = true;
              setBusy(true);
              try {
                if (owner.current !== user?.id) return;
                await post(
                  mode === "help"
                    ? "orders/" + base.order_id + "/refund-help"
                    : "me/refunds/" +
                        base.id +
                        (mode === "receipt" ? "/receipt" : "/dispute"),
                  mode === "help"
                    ? {}
                    : {
                        requestKey: key.current,
                        expectedVersion: Number(base.case_version || 0),
                        note: note.trim(),
                        ...(mode === "receipt"
                          ? {
                              expectedAmount: Number(base.amount),
                              amountVersion: Number(base.amount_version || 1),
                              response: choice,
                              ...(choice === "PARTIAL"
                                ? { receivedAmount: Number(partial) }
                                : {}),
                            }
                          : {}),
                      },
                );
                closeSheet();
                onChange();
                refresh();
                toast(
                  mode === "receipt"
                    ? customerRefundGroup(base) === "confirm"
                      ? "Đã ghi nhận phản hồi. Yêu cầu chuyển sang Đang xử lý."
                      : "Đã ghi nhận phản hồi tiền hoàn của bạn."
                    : mode === "help"
                      ? "Đã báo hệ thống hỗ trợ."
                      : "Đã gửi yêu cầu kiểm tra lại.",
                  {
                    key: "customer-refund-" + base.id,
                    href: "/me/refunds/" + base.id,
                  },
                );
              } catch (e) {
                setError((e as Error).message);
                onChange();
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            <div className="customer-refund-sheet-context">
              <span>
                {base.chef_name} · Đơn #{base.code}
              </span>
              <strong>{money(Number(base.amount))}</strong>
            </div>
            {changed && (
              <p className="notice" role="status">
                Thông tin hồ sơ vừa thay đổi. Hãy kiểm tra lại số tiền và phản
                hồi trước khi gửi.
              </p>
            )}
            {!eligible && (
              <p className="notice">
                Yêu cầu này đã được cập nhật. Đóng hộp thoại để xem tình trạng
                mới.
              </p>
            )}
            {mode === "receipt" && step === 1 && (
              <>
                <fieldset
                  className="customer-refund-choices"
                  disabled={busy || !eligible}
                >
                  <legend>Bạn đã nhận được khoản tiền này chưa?</legend>
                  {[
                    ["FULL", "Đã nhận đủ tiền"],
                    ...(!refundClosed(base)
                      ? [
                          ["PARTIAL", "Mới nhận một phần"],
                          ["NOT_RECEIVED", "Chưa nhận tiền"],
                        ]
                      : []),
                  ].map(([key, label]) => (
                    <label key={key}>
                      <input
                        type="radio"
                        name="receipt-response"
                        value={key}
                        checked={choice === key}
                        onChange={() => {
                          setChoice(key);
                          setError("");
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                {choice === "PARTIAL" && (
                  <label className="field">
                    <span>Tổng số tiền đã nhận (đ)</span>
                    <input
                      name="received-amount"
                      type="number"
                      inputMode="numeric"
                      value={partial}
                      onChange={(e) => setPartial(e.target.value)}
                      min={1}
                      max={Number(base.amount) - 1}
                      step={1}
                      disabled={busy}
                      aria-describedby={
                        error ? "refund-receipt-error" : undefined
                      }
                    />
                    <small>Nhập tổng tiền bạn đã nhận cho yêu cầu này.</small>
                  </label>
                )}
                {refundClosed(base) && (
                  <p className="small muted">
                    Nếu chưa nhận đủ tiền, hãy dùng Yêu cầu kiểm tra lại ở chi
                    tiết hồ sơ.
                  </p>
                )}
              </>
            )}
            {mode === "receipt" && step === 2 && (
              <div className="customer-refund-confirmation">
                <p>
                  {choice === "FULL" ? (
                    <>
                      Bạn xác nhận đã nhận đủ{" "}
                      <strong>{money(Number(base.amount))}</strong> từ bếp.
                    </>
                  ) : choice === "PARTIAL" ? (
                    <>
                      Bạn đã nhận <strong>{money(Number(partial))}</strong>. Còn
                      thiếu theo phản hồi{" "}
                      <strong>
                        {money(Number(base.amount) - Number(partial))}
                      </strong>
                      .
                    </>
                  ) : (
                    "Bạn báo chưa nhận được tiền hoàn từ bếp."
                  )}
                </p>
                <p className="muted">
                  {choice === "FULL"
                    ? "Chỉ xác nhận khi tiền đã vào tài khoản của bạn. Hệ thống sẽ kiểm tra chứng từ trước khi đóng yêu cầu."
                    : "Phản hồi sẽ được gửi tới hệ thống để đối chiếu."}
                </p>
              </div>
            )}
            {mode === "dispute" && (
              <>
                <p>
                  Phản hồi sẽ được gửi tới hệ thống để đối chiếu. Lịch sử xác
                  nhận trước đó được giữ lại.
                </p>
                <label className="field">
                  <span>Lý do</span>
                  <textarea
                    name="note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    minLength={5}
                    maxLength={1000}
                    rows={3}
                    disabled={busy}
                  />
                </label>
              </>
            )}
            {mode === "help" && (
              <p>
                Bạn chưa nhận được tiền hoàn? Hệ thống sẽ nhận thông báo để liên
                hệ và kiểm tra yêu cầu này.
              </p>
            )}
            {error && (
              <p
                id="refund-receipt-error"
                className="notice error"
                role="alert"
              >
                {error}
              </p>
            )}
            <div className="customer-refund-sheet-buttons">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  if (mode === "receipt" && step === 2) {
                    setStep(1);
                    setError("");
                  } else closeSheet();
                }}
              >
                {mode === "receipt" && step === 2 ? "Trở lại" : "Để sau"}
              </button>
              <button
                className="button"
                disabled={busy || !eligible || (mode === "receipt" && !choice)}
                aria-busy={busy}
              >
                {busy
                  ? "Đang gửi…"
                  : mode === "receipt"
                    ? step === 1
                      ? "Tiếp tục"
                      : choice === "FULL"
                        ? "Xác nhận đã nhận đủ"
                        : choice === "PARTIAL"
                          ? "Gửi phản hồi nhận một phần"
                          : "Báo chưa nhận tiền"
                    : mode === "help"
                      ? "Gửi yêu cầu hỗ trợ"
                      : "Gửi phản hồi"}
              </button>
            </div>
          </form>
        </UserSheet>
      )}
    </>
  );
}
