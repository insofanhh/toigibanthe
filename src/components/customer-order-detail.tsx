"use client";
import { ToppingDetails } from "./topping-choice";
import { AnimatedValue } from "./animated-value";
import { DeliveryFeeBreakdown } from "./delivery-fee-breakdown";
import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Phone,
  MapPin,
  Star,
  ChevronRight,
  CalendarDays,
  LoaderCircle,
} from "lucide-react";
import {
  ORDER_LABELS,
  MEAL_NAMES,
  money,
  parseUTC,
  serviceDate,
} from "@/lib/domain";
import { displayServiceDate, deliveryTime } from "@/lib/preorder-domain";
import { kitchenResponse, orderTiming } from "@/lib/order-timing";
import { useApp, post } from "./providers";
import { useLoad, Notice, Button, Field, PageTitle } from "./app";
import { UserSheet } from "./user-sheet";
import { OrderProgress } from "./order-progress";
import { OrderReorder } from "./order-reorder";
import {
  CustomerPaymentRequestForm,
  PaymentRequestList,
} from "./payment-requests";
import { Link } from "./page-motion";
const DeliveryMap = dynamic(
  () => import("./delivery-map").then((m) => m.DeliveryMap),
  { ssr: false, loading: () => <p>Đang tải bản đồ…</p> },
);
export function CustomerOrderDetail({
  data,
  reload,
}: {
  data: any;
  reload: () => void;
}) {
  const params = useSearchParams();
  const { refresh, toast, serverNow } = useApp(),
    o = data.order,
    id = o.id;
  const [now, setNow] = useState(serverNow()),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<"cancel" | "early" | null>(null),
    [map, setMap] = useState(params.get("map") === "1"),
    [qrFailed, setQrFailed] = useState(false),
    [rating, setRating] = useState(0),
    [reviewed, setReviewed] = useState(false),
    [reviewBody, setReviewBody] = useState("");
  const locked = useRef(false);
  const remaining = Math.max(
    0,
    Math.floor((parseUTC(o.expires_at).getTime() - now) / 1000),
  );
  const pending = o.status === "PLACED" && remaining > 0;
  const review = o.payment_status === "PAYMENT_REVIEW";
  const {
    data: qr,
    error: qrError,
    reload: reloadQR,
  } = useLoad(pending && !review ? "orders/" + id + "/qr" : null, [
    o.received_amount,
    o.payment_status,
  ]);
  useEffect(() => setQrFailed(false), [qr?.qr]);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [serverNow]);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") reload();
    };
    const t = setInterval(tick, 10000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);
  useEffect(() => {
    if (o.status === "PLACED" && !remaining) reload();
  }, [o.status, remaining, reload]);
  const closed = ["CANCELLED", "REJECTED", "EXPIRED"].includes(o.status);
  const hasMoney = [
    "PAID_AUTO",
    "PAID_MANUAL",
    "PARTIAL",
    "PAYMENT_REVIEW",
    "REFUND_PENDING",
    "REFUNDED_MANUAL",
  ].includes(o.payment_status);
  const label =
    o.payment_status === "REFUNDED_MANUAL"
      ? "Đã hoàn tiền"
      : o.payment_status === "REFUND_PENDING"
        ? "Chờ hoàn tiền"
        : ["PAID_AUTO", "PAID_MANUAL"].includes(o.payment_status)
          ? "Đã thanh toán"
          : review
            ? "Cần đối soát"
            : o.payment_status === "PARTIAL"
              ? "Đã nhận một phần"
              : o.payment_reported
                ? "Chờ bếp kiểm tra"
                : closed
                  ? "Không cần thanh toán"
                  : "Chờ thanh toán";
  const response = kitchenResponse(o, now);
  const late = Boolean(response?.overdue);
  const canCancel = Boolean(
    late ||
    o.status === "PLACED" ||
    (o.status === "PAID" &&
      (!o.was_preorder ||
        (o.cancel_before && parseUTC(o.cancel_before).getTime() > now))) ||
    (o.status === "ACCEPTED" &&
      Boolean(o.was_preorder) &&
      o.cancel_before &&
      parseUTC(o.cancel_before).getTime() > now),
  );
  useEffect(() => {
    if (confirm === "cancel" && !canCancel) setConfirm(null);
  }, [confirm, canCancel]);
  const timing = orderTiming(o),
    canEarly =
      timing &&
      now < timing.starts &&
      now >= timing.opens &&
      ["ACCEPTED", "PREPARING", "DELIVERING"].includes(o.status) &&
      !o.early_allowed;
  async function act(action: string, note = "") {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const r = await post("orders/" + id + "/action", { action, note });
      setConfirm(null);
      refresh();
      reload();
      toast(
        r.refundRequested
          ? "Đã gửi yêu cầu hoàn tiền cho bếp."
          : action === "report-payment"
            ? "Đang chờ bếp kiểm tra tiền."
            : "Đã cập nhật đơn.",
      );
    } catch (e) {
      toast((e as Error).message);
      reload();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const schedule = (
    <div className="user-order-schedule">
      <CalendarDays size={17} />
      <div>
        <strong>
          {o.service_date
            ? displayServiceDate(o.service_date)
            : displayServiceDate(serviceDate(parseUTC(o.created_at)))}
          {o.was_preorder ? " · Đặt trước" : " · Giao ngay"}
        </strong>
        {o.was_preorder && o.delivery_starts_at ? (
          <p>
            {MEAL_NAMES[o.meal_id as keyof typeof MEAL_NAMES]} ·{" "}
            {deliveryTime(o.delivery_starts_at)}–
            {deliveryTime(o.delivery_ends_at)}
          </p>
        ) : (
          <p>Giao theo thời gian chuẩn bị</p>
        )}
      </div>
    </div>
  );
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast("Đã sao chép.");
    } catch {
      toast("Chưa sao chép được. Nhấn giữ thông tin để chép.");
    }
  }
  return (
    <div className="user-order-detail">
      <PageTitle
        title={pending ? "Thanh toán" : "Đơn #" + o.code}
        subtitle={o.chef_name}
        back
      />
      <section
        className={"panel user-order-hero " + (pending ? "is-payment" : "")}
      >
        <div className="spread">
          <h2>
            {pending
              ? "Chờ thanh toán"
              : late
                ? "Bếp phản hồi chậm"
                : response && o.auto_accepted
                  ? "Đã nhận đơn tự động"
                  : ORDER_LABELS[o.status]}
          </h2>
          <span className="status" data-status={o.payment_status}>
            {label}
          </span>
        </div>
        {pending && (
          <>
            <div className="user-pay-amount">
              <small>
                {review ? "Tổng tiền cần đối soát" : "Số tiền cần chuyển"}
              </small>
              <strong>
                <span>
                  {money(
                    Math.max(0, Number(o.total) - Number(o.received_amount)),
                  )}
                </span>
              </strong>
              <span className="status" data-status="PLACED">
                <Clock size={14} />
                Còn {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </span>
            </div>
            {review ? (
              <Notice error>
                Giao dịch cần đối soát. Không chuyển thêm, hãy liên hệ bếp.
              </Notice>
            ) : (
              <>
                <div className="payment-qr">
                  {qr?.qr && !qrFailed ? (
                    <img
                      src={qr.qr}
                      alt="QR chuyển khoản cho đơn"
                      onError={() => setQrFailed(true)}
                    />
                  ) : (
                    <p>
                      {qrError || qrFailed
                        ? "Chưa tải được QR. Dùng thông tin bên dưới để chuyển khoản."
                        : "Đang tải QR…"}
                    </p>
                  )}
                  {(qrError || qrFailed) && (
                    <button
                      className="text-button"
                      onClick={() => {
                        setQrFailed(false);
                        reloadQR();
                      }}
                    >
                      Tải lại QR
                    </button>
                  )}
                  {qr?.qr && !qrFailed && (
                    <a className="text-button" href={qr.qr + "&download=true"}>
                      <Download size={16} />
                      Tải QR
                    </a>
                  )}
                </div>
                {Number(o.received_amount) > 0 && (
                  <Notice>
                    Đã nhận {money(Number(o.received_amount))}. Còn thiếu{" "}
                    {money(Math.max(0, o.total - Number(o.received_amount)))}.
                  </Notice>
                )}
              </>
            )}
            <div className="user-bank-info">
              {[
                ["Ngân hàng", o.bank_name],
                ["Chủ tài khoản", o.account_name],
                ["Số tài khoản", o.account_no],
                ["Nội dung", o.transfer_content],
              ].map(([name, value]) => (
                <div key={name}>
                  <span>
                    <small>{name}</small>
                    <strong>{value}</strong>
                  </span>
                  <button
                    className="icon-button"
                    aria-label={"Sao chép " + name}
                    onClick={() => void copy(value)}
                  >
                    <Copy size={16} />
                  </button>
                </div>
              ))}
            </div>
            <Notice>
              {o.automatic_payment
                ? "Bếp tự nhận đơn khi hệ thống xác nhận đủ tiền. Chuyển đúng nội dung và chỉ chuyển một lần."
                : "Sau khi chuyển tiền, bấm Tôi đã chuyển khoản để bếp kiểm tra."}
            </Notice>
            {o.automatic_payment ? (
              <Button
                secondary
                onClick={() => {
                  reload();
                  toast("Đã kiểm tra. Nếu đã chuyển tiền, đừng chuyển lại.");
                }}
              >
                Kiểm tra thanh toán
              </Button>
            ) : (
              <Button
                disabled={busy || Boolean(o.payment_reported)}
                onClick={() => void act("report-payment")}
              >
                {o.payment_reported
                  ? "Chờ bếp kiểm tra"
                  : "Tôi đã chuyển khoản"}
              </Button>
            )}
            <p className="muted small">
              Không chuyển khoản sau khi đơn hết hạn.
            </p>
          </>
        )}
        {o.status === "PLACED" && !remaining && (
          <Notice error>
            Đã hết thời gian chuyển khoản. Đang kiểm tra trạng thái đơn…
          </Notice>
        )}
        {schedule}
        {response && (
          <div className={"user-kitchen-wait" + (late ? " is-late" : "")}>
            {late ? (
              <>
                <strong>Bếp chưa báo bắt đầu nấu</strong>
                <p>
                  Bạn có thể chờ thêm hoặc hủy và yêu cầu hoàn tiền trước khi
                  bếp bắt đầu nấu.
                </p>
                {o.chef_phone && (
                  <a
                    className="text-button"
                    href={"tel:" + o.chef_phone.replace(/[^\d+]/g, "")}
                  >
                    <Phone size={16} /> Gọi bếp
                  </a>
                )}
              </>
            ) : now < response.start ? (
              <p>
                Dự kiến bếp bắt đầu nấu lúc{" "}
                {deliveryTime(new Date(response.start).toISOString())} ngày{" "}
                {displayServiceDate(serviceDate(new Date(response.start)))}.
              </p>
            ) : (
              <p>
                {o.kitchen_alert === "COOK_REMINDER"
                  ? "Đã nhắc bếp."
                  : "Đang chờ bếp bắt đầu nấu."}{" "}
                Sau {Math.ceil((response.deadline - now) / 60000)} phút nữa, nếu
                bếp chưa cập nhật, bạn có thể hủy và yêu cầu hoàn tiền.
              </p>
            )}
          </div>
        )}
        {canCancel && !late && Boolean(o.was_preorder) && o.cancel_before && (
          <p className="small muted">
            Hủy trước {deliveryTime(o.cancel_before)} ngày{" "}
            {displayServiceDate(serviceDate(parseUTC(o.cancel_before)))} sau khi
            thanh toán.
          </p>
        )}
        {closed && o.cancellation_reason && (
          <p className="muted">Lý do · {o.cancellation_reason}</p>
        )}
        {o.status === "EXPIRED" && (
          <Notice>
            Đơn đã hết hạn. Nếu đã chuyển tiền, đừng chuyển thêm. Liên hệ bếp và
            cung cấp mã #{o.code} để kiểm tra.
          </Notice>
        )}
        {canCancel && (
          <button
            className={late ? "button secondary" : "text-button user-cancel"}
            disabled={busy}
            onClick={() => setConfirm("cancel")}
          >
            {hasMoney ? "Hủy và yêu cầu hoàn tiền" : "Hủy đơn"}
          </button>
        )}
        {canEarly && (
          <Button secondary disabled={busy} onClick={() => setConfirm("early")}>
            Đồng ý nhận sớm
          </Button>
        )}
        {Boolean(o.early_allowed) && !closed && (
          <p className="small muted">Bạn đã đồng ý nhận sớm.</p>
        )}
      </section>
      <OrderProgress
        autoAccepted={Boolean(o.auto_accepted)}
        status={o.status}
        events={data.events || []}
        confirmedAt={o.payment_confirmed_at}
      />
      {data.paymentRequests?.length > 0 && (
        <PaymentRequestList
          orderId={id}
          values={data.paymentRequests}
          isChef={false}
          canResolve={false}
          onChange={reload}
        />
      )}
      <details className="user-disclosure" open={map ? true : undefined}>
        <summary>
          Giao đến <ChevronRight size={16} />
        </summary>
        <div className="user-disclosure-content">
          <div className="delivery-stop">
            <small>Từ</small>
            <strong>{o.chef_name}</strong>
            <p>{o.chef_address}</p>
            {o.chef_phone && (
              <a
                className="text-button"
                href={"tel:" + o.chef_phone.replace(/[^\d+]/g, "")}
              >
                <Phone size={16} />
                Gọi bếp
              </a>
            )}
          </div>
          <div className="delivery-stop">
            <small>Đến</small>
            <strong>
              {o.recipient} · {o.phone}
            </strong>
            <p>{o.address}</p>
          </div>
          <p className="small muted">
            {Number(o.route_distance_km ?? o.distance_km).toFixed(1)} km{" "}
            {o.route_distance_km !== null ? "theo đường đi" : "ước tính"}
          </p>
          <button className="text-button" onClick={() => setMap((v) => !v)}>
            <MapPin size={16} />
            {map ? "Ẩn bản đồ" : "Xem tuyến dự kiến"}
          </button>
          {map && (
            <>
              <p className="small muted">
                Vị trí xe minh họa tiến trình, chưa có định vị người giao theo
                thời gian thực.
              </p>
              <DeliveryMap order={o} />
            </>
          )}
        </div>
      </details>
      <details
        className="user-disclosure"
        open={o.status === "COMPLETED" ? true : undefined}
      >
        <summary>
          {data.items.reduce((n: number, i: any) => n + Number(i.quantity), 0)}{" "}
          phần · Chi tiết thanh toán <strong>{money(o.total)}</strong>
        </summary>
        <div className="user-disclosure-content summary">
          {data.items.map((i: any) => (
            <div key={i.id} className="user-order-item">
              <img src={i.image_url} alt="" loading="lazy" />
              <span>
                {i.quantity} × {i.name}
                <ToppingDetails
                  items={i.toppings}
                  prices
                  plain={data.items.some((p: any) => p.toppings?.length)}
                />
              </span>
              <strong>{money(i.quantity * i.unit_price)}</strong>
            </div>
          ))}
          <DeliveryFeeBreakdown value={data.deliveryPricing} />
          {o.note && <Notice>Ghi chú · {o.note}</Notice>}
          {[
            ["Tiền món", o.subtotal],
            ["Giảm giá", -o.discount],
            ["Phí giao", o.delivery_fee],
            ["Tổng thanh toán", o.total],
          ].map(([k, v]) => (
            <div key={String(k)} className="spread">
              <span>{k}</span>
              <strong>{money(Number(v))}</strong>
            </div>
          ))}
          <p className="small muted">
            #{o.code} · {parseUTC(o.created_at).toLocaleString("vi-VN")}
          </p>
        </div>
      </details>
      {o.status === "COMPLETED" && (
        <>
          <section className="panel">
            <h2>Đặt lại</h2>
            <OrderReorder orderId={id} items={data.items} />
          </section>
          {data.review || reviewed ? (
            <Notice>
              Đã gửi đánh giá {data.review?.rating || rating}/5 sao.
            </Notice>
          ) : (
            <form
              className="panel form user-review-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!rating || locked.current) return;
                locked.current = true;
                setBusy(true);
                try {
                  await post("orders/" + id + "/review", {
                    rating,
                    body: reviewBody,
                  });
                  setReviewed(true);
                  toast("Đã gửi đánh giá.");
                  reload();
                } catch (e) {
                  toast((e as Error).message);
                } finally {
                  locked.current = false;
                  setBusy(false);
                }
              }}
            >
              <h2>Đánh giá bữa ăn</h2>
              <p className="small muted">
                {[...new Set(data.items.map((i: any) => i.name))].join(" · ")}
              </p>
              <div
                className="user-rating"
                role="radiogroup"
                aria-label="Số sao"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={rating === n}
                    aria-label={n + " sao"}
                    key={n}
                    onClick={() => setRating(n)}
                  >
                    <Star
                      size={28}
                      fill={rating >= n ? "currentColor" : "none"}
                    />
                  </button>
                ))}
              </div>
              <Field label="Nhận xét">
                <textarea
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  maxLength={1000}
                />
              </Field>
              <Button type="submit" disabled={!rating || busy}>
                Gửi đánh giá
              </Button>
            </form>
          )}
        </>
      )}
      {["DELIVERED", "COMPLETED"].includes(o.status) &&
        !data.paymentRequests?.length && (
          <section className="panel user-support">
            <CustomerPaymentRequestForm orderId={id} onChange={reload} />
          </section>
        )}
      <div className="user-order-help">
        {o.chef_phone && !late && (
          <a
            href={"tel:" + o.chef_phone.replace(/[^\d+]/g, "")}
            className="text-button"
          >
            <Phone size={16} />
            Gọi bếp
          </a>
        )}
        <Link href="/help">Trợ giúp đơn hàng</Link>
      </div>
      {o.status === "DELIVERED" && (
        <div className="user-bottom-action user-receipt-action">
          <div>
            <small>Bếp đã báo giao</small>
            <strong>Bạn đã nhận món?</strong>
          </div>
          <Button disabled={busy} onClick={() => void act("COMPLETED")}>
            <CheckCircle2 size={17} />
            Đã nhận món
          </Button>
        </div>
      )}
      {confirm && (
        <UserSheet
          title={
            confirm === "cancel"
              ? hasMoney
                ? "Hủy và yêu cầu hoàn tiền"
                : "Hủy đơn"
              : "Nhận món trước giờ hẹn"
          }
          onClose={() => setConfirm(null)}
          busy={busy}
        >
          <form
            className="form user-sheet-content"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act(
                confirm === "cancel" ? "CANCELLED" : "allow-early",
                String(f.get("note") || ""),
              );
            }}
          >
            {schedule}
            {confirm === "cancel" ? (
              <>
                <p>
                  {hasMoney
                    ? "Bếp sẽ nhận yêu cầu liên hệ và xử lý hoàn tiền. Hoàn tiền cần được xác nhận riêng."
                    : "Nếu đã chuyển tiền, liên hệ bếp sau khi hủy để kiểm tra giao dịch."}
                </p>
                <Field label="Lý do hủy">
                  <textarea
                    name="note"
                    defaultValue={
                      late ? "Bếp chưa phản hồi sau thời gian chờ." : ""
                    }
                    minLength={3}
                    maxLength={500}
                    required
                  />
                </Field>
              </>
            ) : (
              <p>
                Bạn đồng ý để bếp giao và báo đã giao trước khung giờ đã chọn?
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy
                ? "Đang xử lý…"
                : confirm === "cancel"
                  ? "Xác nhận hủy"
                  : "Đồng ý nhận sớm"}
            </Button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Giữ nguyên đơn
            </button>
          </form>
        </UserSheet>
      )}
    </div>
  );
}
