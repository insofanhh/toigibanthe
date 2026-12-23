"use client";
import { CustomerRefundActions, ReceiptStatus } from "./refund-case-actions";
import { AppSelect } from "./app-select";
import { AnimatedValue } from "./animated-value";
import { useRef, useState } from "react";
import { Phone, LoaderCircle } from "lucide-react";
import { FilePicker } from "./file-picker";
import { post, request, useApp } from "./providers";
import {
  money,
  parseUTC,
  PAYMENT_REQUEST_KINDS,
  PAYMENT_REQUEST_STATUSES,
} from "@/lib/domain";

export type PaymentRequest = {
  id: string;
  kind: string;
  amount: number;
  note: string;
  status: string;
  created_at: string;
  due_at?: string | null;
  help_at?: string | null;
  escalated_at?: string | null;
  mandatory?: number;
  overdue?: number;
  held?: number;
  contact_phone: string;
  resolution_note?: string;
  evidence_asset_id?: string;
  evidence_name?: string;
  resolution_type?: string;
  submitted_at?: string;
  review_note?: string;
  reviewed_at?: string;
  code?: string;
  chef_name?: string;
  case_version?: number;
  amount_version?: number;
  receipt_response?: string;
  receipt_eligible?: number;
  disputed?: number;
  dispute_reason?: string;
};

export function RefundDeadline({
  value,
  role,
}: {
  value: PaymentRequest;
  role: "admin" | "chef" | "customer";
}) {
  if (!value.due_at) return null;
  const review = value.status === "REVIEW";
  const heading = review
    ? "Admin duyệt"
    : value.mandatory
      ? "Bếp hoàn tiền"
      : "Bếp phản hồi";
  const when = parseUTC(value.due_at).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  return (
    <div
      className={
        "refund-deadline" +
        (value.held || value.overdue || value.help_at ? " urgent" : "")
      }
    >
      <strong>
        {heading} · {value.overdue ? "Quá hạn từ" : "Hạn"} {when}
      </strong>
      {!!value.held && (
        <span>
          {role === "customer"
            ? "Bếp đang tạm ngừng nhận đơn mới."
            : "Đang ngừng nhận đơn mới đến khi Admin duyệt hết các khoản hoàn quá hạn."}
        </span>
      )}
      {role === "chef" && !review && !!value.mandatory && !value.held && (
        <span>
          {value.receipt_response === "FULL"
            ? "Khách đã nhận đủ. Gửi chứng từ trước hạn, không chuyển thêm tiền."
            : "Hoàn tiền và gửi bằng chứng trước hạn để tiếp tục nhận đơn mới."}
        </span>
      )}
      {role === "admin" &&
        !!value.help_at &&
        value.receipt_response !== "FULL" && (
          <span>Khách báo chưa nhận tiền. Hãy liên hệ trước khi duyệt.</span>
        )}
      {role === "customer" && !!(value.help_at || value.escalated_at) && (
        <span>Đã báo Admin hỗ trợ. Bạn không cần gửi lại yêu cầu.</span>
      )}
    </div>
  );
}

function RefundHelp({
  orderId,
  onChange,
}: {
  orderId: string;
  onChange: () => void;
}) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <button
      type="button"
      className="text-button"
      disabled={busy || sent}
      onClick={async () => {
        if (
          !window.confirm(
            "Bạn chưa nhận được tiền hoàn? Admin sẽ nhận thông báo để liên hệ và kiểm tra đơn này.",
          )
        )
          return;
        setBusy(true);
        try {
          await post("orders/" + orderId + "/refund-help", {});
          setSent(true);
          toast("Đã báo Admin hỗ trợ.");
          onChange();
        } catch (e) {
          toast((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {sent
        ? "Đã báo Admin"
        : busy
          ? "Đang gửi…"
          : "Chưa nhận tiền? Nhờ Admin hỗ trợ"}
    </button>
  );
}

export function PaymentRequestEvidence({ value }: { value: PaymentRequest }) {
  if (!value.evidence_asset_id) return null;
  return (
    <div className="payment-request-evidence">
      <p className="small">
        {value.resolution_type === "REFUNDED"
          ? value.status === "REFUNDED"
            ? "Đã duyệt bằng chứng hoàn tiền"
            : "Bằng chứng hoàn tiền do bếp gửi"
          : "Bằng chứng đối soát do bếp gửi"}
      </p>
      <p className="payment-request-note">{value.resolution_note}</p>
      <a
        className="text-button"
        href={`/api/files/${value.evidence_asset_id}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Xem bằng chứng: {value.evidence_name || "Tệp đính kèm"}
      </a>
      {value.submitted_at && (
        <p className="muted small">
          Gửi hệ thống:{" "}
          {parseUTC(value.submitted_at).toLocaleString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh",
          })}
        </p>
      )}
    </div>
  );
}

export function CustomerPaymentRequestForm({
  orderId,
  onChange,
}: {
  orderId: string;
  onChange: () => void;
}) {
  const { user, toast } = useApp();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [submitted, setSubmitted] = useState(false);
  const locked = useRef(false);
  if (submitted)
    return (
      <div className="notice">Đã gửi yêu cầu. Vui lòng chờ bếp xử lý.</div>
    );
  return (
    <>
      <button className="text-button" onClick={() => setOpen(!open)}>
        Yêu cầu đối soát / hoàn tiền
      </button>
      {open && (
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (locked.current) return;
            const f = new FormData(e.currentTarget);
            locked.current = true;
            setBusy(true);
            try {
              await post(`orders/${orderId}/exception`, {
                kind: f.get("kind"),
                amount: Number(f.get("amount")),
                note: f.get("note"),
                phone: f.get("phone"),
              });
              setSubmitted(true);
              toast("Đã gửi yêu cầu cho bếp.");
              onChange();
            } catch (e) {
              toast((e as Error).message);
              onChange();
            } finally {
              locked.current = false;
              setBusy(false);
            }
          }}
        >
          <label className="field">
            <span>Loại yêu cầu</span>
            <AppSelect name="kind">
              {Object.entries(PAYMENT_REQUEST_KINDS).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </AppSelect>
          </label>
          <label className="field">
            <span>Số tiền</span>
            <input
              name="amount"
              type="number"
              min={0}
              max={100000000}
              required
            />
          </label>
          <label className="field">
            <span>Số điện thoại liên hệ</span>
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={user?.phone || ""}
              placeholder="Nhập số điện thoại để bếp liên hệ"
              minLength={10}
              maxLength={20}
              required
            />
          </label>
          <label className="field">
            <span>Nội dung yêu cầu</span>
            <textarea
              name="note"
              placeholder="Thông tin giao dịch và đề nghị xử lý"
              minLength={5}
              maxLength={1000}
              required
            />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {busy ? "Đang gửi…" : "Gửi yêu cầu"}
          </button>
        </form>
      )}
    </>
  );
}

function ResolutionForm({
  orderId,
  value,
  onChange,
}: {
  orderId: string;
  value: PaymentRequest;
  onChange: () => void;
}) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false),
    [asset, setAsset] = useState<{ id: string; url: string } | null>(null);
  const locked = useRef(false);
  return (
    <form
      className="form payment-resolution-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (locked.current) return;
        const f = new FormData(e.currentTarget),
          file = f.get("evidence") as File;
        locked.current = true;
        setBusy(true);
        try {
          let proof = asset;
          if (!proof) {
            if (!file?.size) throw new Error("Chọn bằng chứng giải quyết.");
            if (file.size > 3 * 1024 * 1024)
              throw new Error("Bằng chứng tối đa 3 MB.");
            const upload = new FormData();
            upload.set("kind", "document");
            upload.set("file", file);
            proof = await request("upload", { method: "POST", body: upload });
            setAsset(proof);
          }
          await post(`orders/${orderId}/exception-resolution`, {
            requestId: value.id,
            note: f.get("note"),
            resolution: f.get("resolution"),
            evidenceAssetId: proof!.id,
          });
          toast("Đã gửi bằng chứng. Chờ hệ thống duyệt.");
          onChange();
        } catch (e) {
          toast((e as Error).message);
          onChange();
        } finally {
          locked.current = false;
          setBusy(false);
        }
      }}
    >
      <h3>Bằng chứng giải quyết</h3>
      <label className="field">
        <span>Kết quả xử lý</span>
        <AppSelect
          name="resolution"
          defaultValue={value.kind === "REFUND" ? "REFUNDED" : "RESOLVED"}
          disabled={busy}
        >
          {!value.mandatory && (
            <option value="RESOLVED">Đã giải quyết đối soát</option>
          )}
          <option value="REFUNDED">Đã hoàn tiền cho khách</option>
        </AppSelect>
      </label>
      <label className="field">
        <span>Nội dung giải quyết</span>
        <textarea
          name="note"
          minLength={5}
          maxLength={2000}
          placeholder="Thông tin trao đổi với khách và cách bếp đã giải quyết"
          required
          disabled={busy}
        />
      </label>
      <label className="field">
        <span>Bằng chứng (ảnh hoặc PDF, tối đa 3 MB)</span>
        <FilePicker
          aria-label="Bằng chứng (ảnh hoặc PDF, tối đa 3 MB)"
          buttonLabel="Chọn bằng chứng"
          busy={busy}
          name="evidence"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          required={!asset}
          disabled={busy}
          onChange={() => setAsset(null)}
        />
      </label>
      {asset && (
        <a
          className="text-button"
          href={asset.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Xem tệp đã tải lên
        </a>
      )}
      <button className="button" type="submit" disabled={busy}>
        {busy ? (
          <>
            <LoaderCircle size={16} className="spin" /> Đang gửi…
          </>
        ) : (
          "Gửi bằng chứng cho hệ thống"
        )}
      </button>
    </form>
  );
}

export function PaymentRequestList({
  orderId,
  values,
  isChef,
  canResolve,
  onChange,
}: {
  orderId: string;
  values: PaymentRequest[];
  isChef: boolean;
  canResolve: boolean;
  onChange: () => void;
}) {
  return (
    <div className="panel payment-requests">
      <h2>
        {isChef
          ? "Yêu cầu đối soát / hoàn tiền của khách"
          : "Yêu cầu đối soát / hoàn tiền"}
      </h2>
      {!values.length ? (
        <p className="muted small">
          Khách chưa gửi yêu cầu đối soát / hoàn tiền cho đơn này.
        </p>
      ) : (
        values.map((value) => (
          <article className="payment-request" key={value.id}>
            <div className="payment-request-heading">
              <h3>{PAYMENT_REQUEST_KINDS[value.kind] || "Yêu cầu đối soát"}</h3>
              <span className="status" data-status={value.status}>
                {PAYMENT_REQUEST_STATUSES[value.status] || value.status}
              </span>
            </div>
            <RefundDeadline value={value} role={isChef ? "chef" : "customer"} />
            {!isChef &&
              value.due_at &&
              !value.help_at &&
              !value.escalated_at &&
              (value.kind === "REFUND" ||
                value.resolution_type === "REFUNDED") && (
                <RefundHelp orderId={orderId} onChange={onChange} />
              )}
            {!isChef && !value.due_at && (
              <p className="muted small">
                {value.status === "OPEN"
                  ? "Đã gửi yêu cầu. Vui lòng chờ bếp xử lý."
                  : value.status === "REVIEW"
                    ? "Bếp đã gửi bằng chứng. Vui lòng chờ hệ thống duyệt."
                    : "Hệ thống đã duyệt giải quyết yêu cầu của bạn."}
              </p>
            )}
            <p className="small">
              Số tiền: <AnimatedValue>{money(value.amount)}</AnimatedValue>
            </p>
            <p className="payment-request-note">{value.note}</p>
            <p className="small">
              Số điện thoại liên hệ: {value.contact_phone || "Chưa có"}
            </p>
            {isChef && value.contact_phone && (
              <a
                className="text-button payment-request-call"
                href={`tel:${value.contact_phone.replace(/[^+0-9]/g, "")}`}
              >
                <Phone size={16} /> Gọi khách
              </a>
            )}
            <time
              className="muted small"
              dateTime={parseUTC(value.created_at).toISOString()}
            >
              {parseUTC(value.created_at).toLocaleString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              })}
            </time>
            {isChef ? (
              <>
                <ReceiptStatus value={value} />
                {value.receipt_response === "FULL" &&
                  value.status === "OPEN" && (
                    <p className="notice">
                      Khách đã nhận đủ. Chỉ cần bổ sung chứng từ, không chuyển
                      thêm tiền.
                    </p>
                  )}
              </>
            ) : (
              <CustomerRefundActions value={value} onChange={onChange} />
            )}
            <PaymentRequestEvidence value={value} />
            {value.review_note && (
              <div className="notice">Hệ thống: {value.review_note}</div>
            )}
            {canResolve && value.status === "OPEN" && (
              <ResolutionForm
                orderId={orderId}
                value={value}
                onChange={onChange}
              />
            )}
          </article>
        ))
      )}
    </div>
  );
}

export function AdminPaymentRequestReview({
  value,
  onChange,
}: {
  value: PaymentRequest;
  onChange: () => void;
}) {
  const { toast } = useApp(),
    [busy, setBusy] = useState(false);
  const locked = useRef(false);
  return (
    <form
      className="form payment-resolution-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (locked.current) return;
        const f = new FormData(
          e.currentTarget,
          (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement,
        );
        locked.current = true;
        setBusy(true);
        try {
          await post(`admin/exceptions/${value.id}`, {
            expectedVersion: Number(value.case_version || 0),
            action: f.get("decision"),
            note: f.get("note"),
          });
          toast(
            f.get("decision") === "APPROVE"
              ? "Đã duyệt giải quyết."
              : "Đã yêu cầu bếp bổ sung bằng chứng.",
          );
          onChange();
        } catch (e) {
          toast((e as Error).message);
        } finally {
          locked.current = false;
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>Nhận xét của hệ thống</span>
        <textarea
          name="note"
          minLength={5}
          maxLength={500}
          placeholder="Kết quả kiểm tra bằng chứng hoặc nội dung cần bếp bổ sung"
          required
          disabled={busy}
        />
      </label>
      <div className="form-row">
        <button
          className="button"
          type="submit"
          name="decision"
          value="APPROVE"
          disabled={
            busy ||
            Boolean(value.disputed) ||
            Boolean(value.mandatory && value.resolution_type !== "REFUNDED")
          }
        >
          Duyệt giải quyết
        </button>
        <button
          className="button secondary"
          type="submit"
          name="decision"
          value="REJECT"
          disabled={busy}
        >
          Yêu cầu bổ sung
        </button>
      </div>
    </form>
  );
}
