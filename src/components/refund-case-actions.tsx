"use client";
import { useRef, useState } from "react";
import {
  Phone,
  Copy,
  CheckCheck,
  TriangleAlert,
  MessageCircle,
  ShieldAlert,
} from "lucide-react";
import { useApp, post } from "./providers";
import { useLoad } from "./app";
import { UserSheet } from "./user-sheet";
import { AppSelect } from "./app-select";
import { AppDateInput } from "./app-date-input";
import { FilePicker } from "./file-picker";
import { request } from "./providers";
import { contactPhone } from "@/lib/contact-phone";
import { money, parseUTC } from "@/lib/domain";
type Value = Record<string, any>;
const date = (s: string) =>
  parseUTC(s).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
export function ReceiptStatus({ value: v }: { value: Value }) {
  const response = v.receipt_response || "UNKNOWN";
  return (
    <div className="refund-response" aria-live="polite">
      <span
        className="status"
        data-status={
          v.disputed
            ? "REJECTED"
            : response === "FULL"
              ? "COMPLETED"
              : response === "PARTIAL" || response === "NOT_RECEIVED"
                ? "OPEN"
                : "REVIEW"
        }
      >
        {response === "FULL"
          ? "Khách đã nhận đủ"
          : response === "PARTIAL"
            ? "Khách báo nhận một phần"
            : response === "NOT_RECEIVED"
              ? "Khách báo chưa nhận"
              : "Khách chưa xác nhận"}
      </span>
      {!!v.disputed && (
        <span className="status" data-status="REJECTED">
          Cần kiểm tra lại
        </span>
      )}
      {response !== "UNKNOWN" && (
        <span className="small">
          {response === "PARTIAL"
            ? money(Number(v.received_amount)) +
              " · Còn thiếu theo phản hồi " +
              money(Math.max(0, Number(v.amount) - Number(v.received_amount)))
            : response === "FULL"
              ? "Đã xác nhận " + money(Number(v.received_amount))
              : null}
          {v.confirmed_at && " · " + date(v.confirmed_at)}
        </span>
      )}
      {!!v.disputed && (
        <p className="small">
          Admin đang kiểm tra phản hồi. Lịch sử xác nhận trước đó được giữ lại.
        </p>
      )}
    </div>
  );
}
export function CustomerRefundActions({
  value: v,
  onChange,
}: {
  value: Value;
  onChange: () => void;
}) {
  const { toast, refresh } = useApp();
  const [mode, setMode] = useState(""),
    [busy, setBusy] = useState(false),
    [partial, setPartial] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    key = useRef("");
  const open = (m: string) => {
    setError("");
    key.current = crypto.randomUUID();
    setMode(m);
    setPartial(false);
  };
  const finished = ["REFUNDED", "RESOLVED"].includes(v.status);
  if (!v.receipt_eligible || v.refund_tracking_enabled === 0)
    return <ReceiptStatus value={v} />;
  return (
    <div className="refund-case-actions">
      <ReceiptStatus value={v} />
      {!v.disputed && (
        <div className="refund-button-row">
          {v.receipt_response !== "FULL" && (
            <button
              type="button"
              className="button"
              onClick={() => open("FULL")}
            >
              <CheckCheck size={17} />
              Đã nhận tiền
            </button>
          )}
          {!finished && v.receipt_response !== "FULL" && (
            <button
              type="button"
              className="button secondary"
              onClick={() => open("MISSING")}
            >
              Chưa nhận đủ
            </button>
          )}
          {(finished || v.receipt_response === "FULL") && (
            <button
              type="button"
              className="text-button"
              onClick={() => open("DISPUTE")}
            >
              {v.receipt_response === "FULL"
                ? "Báo nhầm"
                : "Yêu cầu kiểm tra lại"}
            </button>
          )}
        </div>
      )}
      {v.receipt_response === "FULL" && v.status === "OPEN" && (
        <p className="small muted">
          Đã ghi nhận. Bếp cần gửi chứng từ, Admin sẽ kiểm tra tiếp.
        </p>
      )}
      {mode && (
        <UserSheet
          className="refund-sheet"
          title={
            mode === "FULL"
              ? "Xác nhận nhận tiền"
              : mode === "MISSING"
                ? "Phản hồi tiền hoàn"
                : "Yêu cầu kiểm tra lại"
          }
          busy={busy}
          onClose={() => setMode("")}
        >
          <form
            className="form user-sheet-content"
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              setError("");
              const f = new FormData(e.currentTarget);
              try {
                const input = {
                  requestKey: key.current,
                  expectedVersion: Number(v.case_version || 0),
                  note: String(f.get("note") || ""),
                };
                await post(
                  "me/refunds/" +
                    v.id +
                    (mode === "DISPUTE" ? "/dispute" : "/receipt"),
                  mode === "DISPUTE"
                    ? input
                    : {
                        ...input,
                        expectedAmount: Number(v.amount),
                        amountVersion: Number(v.amount_version || 1),
                        response:
                          mode === "FULL"
                            ? "FULL"
                            : partial
                              ? "PARTIAL"
                              : "NOT_RECEIVED",
                        ...(partial
                          ? { receivedAmount: Number(f.get("amount")) }
                          : {}),
                      },
                );
                toast(
                  mode === "FULL"
                    ? "Đã ghi nhận bạn nhận đủ tiền."
                    : "Đã gửi phản hồi cho Admin.",
                );
                setMode("");
                refresh();
                onChange();
              } catch (e) {
                setError((e as Error).message);
                onChange();
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            <p>
              Đơn #{v.code || String(v.id).slice(0, 8)}
              {v.chef_name ? " · " + v.chef_name : ""}
            </p>
            <strong>{money(Number(v.amount))}</strong>
            {mode === "FULL" ? (
              <p>
                Chỉ xác nhận khi bạn đã nhận đủ số tiền này từ bếp. Admin sẽ
                kiểm tra chứng từ trước khi đóng yêu cầu.
              </p>
            ) : mode === "MISSING" ? (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={partial}
                    onChange={(e) => setPartial(e.target.checked)}
                  />
                  Đã nhận một phần
                </label>
                {partial && (
                  <label className="field">
                    <span>Tổng số tiền đã nhận (đ)</span>
                    <input
                      name="amount"
                      type="number"
                      inputMode="numeric"
                      required
                      min={1}
                      max={Number(v.amount) - 1}
                      step={1}
                    />
                  </label>
                )}
              </>
            ) : (
              <p>
                Phản hồi này sẽ được gửi tới Admin để đối chiếu. Lịch sử trước
                đó được giữ lại.
              </p>
            )}
            {mode !== "FULL" && (
              <label className="field">
                <span>{mode === "DISPUTE" ? "Lý do" : "Thông tin thêm"}</span>
                <textarea
                  name="note"
                  required={mode === "DISPUTE"}
                  minLength={mode === "DISPUTE" ? 5 : undefined}
                  maxLength={1000}
                />
              </label>
            )}
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <div className="refund-button-row">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setMode("")}
              >
                Để sau
              </button>
              <button className="button" disabled={busy} aria-busy={busy}>
                {busy
                  ? "Đang gửi…"
                  : mode === "FULL"
                    ? "Xác nhận đã nhận đủ"
                    : "Gửi phản hồi"}
              </button>
            </div>
          </form>
        </UserSheet>
      )}
    </div>
  );
}
const outcomes = {
  CONTACTED: "Đã liên hệ",
  NO_ANSWER: "Không nghe máy",
  INVALID_PHONE: "Sai số",
  PROMISED: "Hẹn hoàn tiền",
  REFUSED: "Từ chối",
};
export function AdminRefundControls({
  value: v,
  onChange,
}: {
  value: Value;
  onChange: () => void;
}) {
  const { toast, refresh } = useApp(),
    [mode, setMode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [emergency, setEmergency] = useState(false);
  const [appointment, setAppointment] = useState("");
  const locked = useRef(false),
    key = useRef("");
  const history = useLoad(
    ["HISTORY", "SUSPEND", "RESTORE"].includes(mode)
      ? "admin/exceptions/" + v.id
      : null,
  );
  const open = (m: string) => {
    key.current = crypto.randomUUID();
    setError("");
    setEmergency(false);
    setAppointment("");
    setMode(m);
  };
  const pending = ["OPEN", "REVIEW"].includes(v.status);
  const phones = [
    ["bếp", contactPhone(v.chef_phone)],
    ["khách", contactPhone(v.contact_phone)],
  ];
  if (v.refund_tracking_enabled === 0) return <ReceiptStatus value={v} />;
  return (
    <div className="refund-admin-controls">
      <ReceiptStatus value={v} />
      <div className="refund-contacts">
        {phones.map(([name, phone]) => (
          <div key={name}>
            {phone ? (
              <>
                <a className="button secondary" href={"tel:" + phone}>
                  <Phone size={16} />
                  Gọi {name}
                </a>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={"Sao chép số " + name}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(phone);
                      toast("Đã sao chép số.");
                    } catch {
                      toast("Số liên hệ " + phone);
                    }
                  }}
                >
                  <Copy size={16} />
                </button>
              </>
            ) : (
              <button className="button secondary" type="button" disabled>
                <Phone size={16} />
                Gọi {name}
              </button>
            )}
            {!phone && (
              <small>
                {name === "bếp"
                  ? "Bếp chưa cập nhật số điện thoại"
                  : "Chưa có số khách"}
              </small>
            )}
          </div>
        ))}
      </div>
      {v.next_contact_at && (
        <p className="small">Hẹn liên hệ lại · {date(v.next_contact_at)}</p>
      )}
      {v.last_warning_at && (
        <p className="small">Đã cảnh báo · {date(v.last_warning_at)}</p>
      )}
      {!!v.disputed && (
        <p className="notice error">
          Khách đề nghị kiểm tra lại · {v.dispute_reason}
        </p>
      )}
      <div className="refund-button-row">
        {(pending || Boolean(v.disputed)) && (
          <button
            className="button secondary"
            type="button"
            onClick={() => open("CONTACT")}
          >
            <Phone size={16} />
            Ghi liên hệ
          </button>
        )}
        {pending && (
          <button
            className="button secondary"
            type="button"
            onClick={() => open("WARNING")}
          >
            <TriangleAlert size={16} />
            Gửi cảnh báo
          </button>
        )}
        {pending && !phones[0][1] && (
          <button
            className="text-button"
            type="button"
            onClick={() => open("PHONE_REMINDER")}
          >
            Nhắc cập nhật số
          </button>
        )}
        {!!v.disputed && (
          <button
            className="button"
            type="button"
            onClick={() => open("DISPUTE_REVIEW")}
          >
            Xử lý tranh chấp
          </button>
        )}
        <button
          className="text-button"
          type="button"
          onClick={() => open("HISTORY")}
        >
          <MessageCircle size={16} />
          Lịch sử xử lý
        </button>
      </div>
      <details>
        <summary>Thao tác với bếp</summary>
        <div className="refund-button-row">
          {(pending || Boolean(v.disputed)) && v.chef_status === "approved" && (
            <button
              className="button secondary danger"
              type="button"
              onClick={() => open("SUSPEND")}
            >
              <ShieldAlert size={16} />
              Tạm dừng bếp
            </button>
          )}
          {v.chef_status === "suspended" && (
            <>
              <span className="status" data-status="REJECTED">
                Bếp tạm dừng thủ công
              </span>
              <button
                className="button secondary"
                type="button"
                onClick={() => open("RESTORE")}
              >
                Mở lại bếp
              </button>
            </>
          )}
          <a
            className="text-button"
            href={"/admin?tab=chefs&chef=" + v.chef_id}
          >
            Xem hồ sơ bếp
          </a>
        </div>
      </details>
      {mode && (
        <UserSheet
          className="refund-sheet"
          title={
            mode === "HISTORY"
              ? "Lịch sử xử lý"
              : mode === "SUSPEND"
                ? "Tạm dừng bếp"
                : mode === "RESTORE"
                  ? "Mở lại bếp"
                  : mode === "CONTACT"
                    ? "Ghi nhận liên hệ"
                    : mode === "DISPUTE_REVIEW"
                      ? "Kết luận kiểm tra"
                      : "Gửi nhắc tới bếp"
          }
          busy={busy}
          onClose={() => setMode("")}
        >
          {mode === "HISTORY" ? (
            <div className="user-sheet-content refund-timeline">
              {history.error ? (
                <p className="notice error">
                  {history.error}
                  <button type="button" onClick={history.reload}>
                    Thử lại
                  </button>
                </p>
              ) : !history.data ? (
                <p>Đang tải…</p>
              ) : history.data.events.length ? (
                history.data.events.map((e: Value) => {
                  const d =
                    typeof e.detail === "string"
                      ? JSON.parse(e.detail)
                      : e.detail;
                  const labels: Record<string, string> = {
                    CONTACT: "Ghi nhận liên hệ",
                    WARNING: "Gửi cảnh báo",
                    PHONE_REMINDER: "Nhắc cập nhật số",
                    RECEIPT: "Khách phản hồi",
                    DISPUTE: "Yêu cầu kiểm tra",
                    DISPUTE_REVIEW: "Kết luận kiểm tra",
                    SUBMIT: "Bếp gửi chứng từ",
                    REVIEW: "Admin kiểm tra",
                    CHEF_STATUS: "Trạng thái bếp",
                  };
                  return (
                    <article key={e.id}>
                      <strong>{labels[e.action] || "Cập nhật"}</strong>
                      <small>
                        {date(e.created_at)} ·{" "}
                        {e.actor_role === "admin"
                          ? "Admin"
                          : e.actor_role === "chef"
                            ? "Bếp"
                            : "Khách"}
                      </small>
                      <p>
                        {d.party === "chef"
                          ? "Bếp"
                          : d.party === "customer"
                            ? "Khách"
                            : ""}
                        {d.outcome
                          ? " · " + (outcomes as Value)[d.outcome]
                          : ""}{" "}
                        {d.note || d.reason || ""}
                        {d.response
                          ? " · " +
                            (
                              {
                                FULL: "Đã nhận đủ",
                                PARTIAL: "Nhận một phần",
                                NOT_RECEIVED: "Chưa nhận",
                              } as Value
                            )[d.response]
                          : ""}
                        {d.nextContactAt
                          ? " · Hẹn " + date(d.nextContactAt)
                          : ""}
                      </p>
                    </article>
                  );
                })
              ) : (
                <p>Chưa có ghi nhận liên hệ.</p>
              )}
            </div>
          ) : (
            <form
              className="form user-sheet-content"
              onSubmit={async (e) => {
                e.preventDefault();
                if (locked.current) return;
                locked.current = true;
                setBusy(true);
                setError("");
                const f = new FormData(e.currentTarget);
                try {
                  const base = {
                    note: String(f.get("note") || ""),
                    requestKey: key.current,
                    expectedVersion: Number(v.case_version || 0),
                  };
                  if (mode === "SUSPEND" || mode === "RESTORE") {
                    await post("admin/chefs/" + v.chef_id, {
                      status: mode === "SUSPEND" ? "suspended" : "approved",
                      reason: base.note,
                      sourceRequestId: pending || v.disputed ? v.id : undefined,
                      expectedStatus: v.chef_status,
                      emergency,
                      requestKey: key.current,
                    });
                  } else {
                    let evidenceAssetId;
                    const file = f.get("evidence") as File | null;
                    if (file?.size) {
                      if (file.size > 3 * 1024 * 1024)
                        throw new Error("Bằng chứng tối đa 3 MB.");
                      const data = new FormData();
                      data.set("kind", "document");
                      data.set("file", file);
                      evidenceAssetId = (
                        await request("upload", { method: "POST", body: data })
                      ).id;
                    }
                    await post("admin/exceptions/" + v.id + "/case", {
                      ...base,
                      action: mode,
                      ...(mode === "CONTACT"
                        ? {
                            party: f.get("party"),
                            outcome: f.get("outcome"),
                            ...(f.get("nextContactAt")
                              ? {
                                  nextContactAt: new Date(
                                    String(f.get("nextContactAt")),
                                  ).toISOString(),
                                }
                              : {}),
                          }
                        : {}),
                      ...(mode === "DISPUTE_REVIEW"
                        ? {
                            decision: f.get("decision"),
                            ...(evidenceAssetId ? { evidenceAssetId } : {}),
                          }
                        : {}),
                    });
                  }
                  toast("Đã lưu xử lý.");
                  setMode("");
                  refresh();
                  onChange();
                } catch (e) {
                  setError((e as Error).message);
                  onChange();
                } finally {
                  locked.current = false;
                  setBusy(false);
                }
              }}
            >
              <p>
                Đơn #{v.code} · {v.chef_name} · {money(Number(v.amount))}
              </p>
              {mode === "CONTACT" && (
                <>
                  <label className="field">
                    <span>Bên liên hệ</span>
                    <AppSelect name="party">
                      <option value="chef">Bếp</option>
                      <option value="customer">Khách</option>
                    </AppSelect>
                  </label>
                  <label className="field">
                    <span>Kết quả</span>
                    <AppSelect name="outcome">
                      {Object.entries(outcomes).map(([k, t]) => (
                        <option key={k} value={k}>
                          {t}
                        </option>
                      ))}
                    </AppSelect>
                  </label>
                  <label className="field">
                    <span>Hẹn liên hệ lại (nếu có)</span>
                    <AppDateInput
                      name="nextContactAt"
                      type="datetime-local"
                      value={appointment}
                      onChange={(e) => setAppointment(e.target.value)}
                    />
                  </label>
                  <p className="muted small">
                    Hẹn liên hệ không thay đổi hạn hoàn tiền của hồ sơ.
                  </p>
                  {appointment &&
                    v.due_at &&
                    new Date(appointment).getTime() >
                      parseUTC(v.due_at).getTime() && (
                      <p className="notice">
                        Giờ hẹn vượt hạn hiện tại. Bếp vẫn chịu quy tắc quá hạn
                        của hồ sơ.
                      </p>
                    )}
                </>
              )}
              {mode === "DISPUTE_REVIEW" && (
                <>
                  <label className="field">
                    <span>Kết luận</span>
                    <AppSelect name="decision">
                      <option value="INVESTIGATE">Cần xác minh thêm</option>
                      <option value="MORE_REFUND">Cần hoàn thêm</option>
                      <option value="REFUND_PROVEN">Đủ căn cứ đã hoàn</option>
                    </AppSelect>
                  </label>
                  <label className="field">
                    <span>
                      Bằng chứng riêng tư (dùng chứng từ bếp nếu đã có)
                    </span>
                    <FilePicker
                      name="evidence"
                      accept="image/*,application/pdf"
                      disabled={busy}
                    />
                  </label>
                </>
              )}
              {mode === "SUSPEND" && (
                <>
                  <p className="notice">
                    {history.data?.impact
                      ? "Đơn đang xử lý " +
                        history.data.impact.active_orders +
                        " · Đơn tương lai " +
                        history.data.impact.future_orders +
                        " · Yêu cầu mở " +
                        history.data.impact.requests
                      : "Đang kiểm tra các đơn liên quan…"}
                  </p>
                  <p className="notice error">
                    Dừng nhận đơn mới của bếp này. Đơn cũ và khoản hoàn còn phải
                    xử lý. Cần Admin mở lại sau khi hết các hạn chế.
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={emergency}
                      onChange={(e) => setEmergency(e.target.checked)}
                    />
                    Can thiệp khẩn cấp, đã có căn cứ
                  </label>
                  <p className="muted small">
                    Quy trình thường cần gửi cảnh báo và ghi kết quả liên hệ
                    trước.
                  </p>
                </>
              )}
              {mode === "RESTORE" && (
                <p className="notice">
                  Lịch đã đăng còn hiệu lực có thể nhận đơn trở lại. Các phiên
                  đã đóng cần bếp tự mở. Kiểm tra hồ sơ và đơn đang chạy trước
                  khi tiếp tục.
                </p>
              )}
              {mode === "WARNING" && (
                <p className="notice">
                  {v.receipt_response === "FULL"
                    ? "Khách đã xác nhận đủ. Chỉ nhắc nộp chứng từ, không yêu cầu chuyển thêm."
                    : "Bếp sẽ nhận cảnh báo gắn với khoản hoàn và hạn hiện tại. Khoảng cách hai lần nhắc tối thiểu 30 phút."}
                </p>
              )}
              <label className="field">
                <span>
                  {mode === "CONTACT"
                    ? "Ghi chú nội bộ"
                    : mode === "WARNING"
                      ? "Nội dung cảnh báo"
                      : "Lý do / căn cứ"}
                </span>
                <textarea name="note" required minLength={5} maxLength={1000} />
              </label>
              {error && (
                <p className="notice error" role="alert">
                  {error}
                </p>
              )}
              <div className="refund-button-row">
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => setMode("")}
                >
                  Để sau
                </button>
                <button className="button" disabled={busy} aria-busy={busy}>
                  {busy
                    ? "Đang lưu…"
                    : mode === "SUSPEND"
                      ? "Xác nhận tạm dừng"
                      : "Xác nhận lưu"}
                </button>
              </div>
            </form>
          )}
        </UserSheet>
      )}
    </div>
  );
}
