"use client";
import { ToppingDetails } from "./topping-choice";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Check,
  ChevronDown,
  CookingPot,
  MapPin,
  MessageSquareText,
  MoreHorizontal,
  Phone,
  Truck,
  Wallet,
} from "lucide-react";
import { Button, Notice, PageTitle } from "./app";
import { DeliveryFeeBreakdown } from "./delivery-fee-breakdown";
import { useApp, post } from "./providers";
import { ChefSheet } from "./chef-sheet";
import { OrderProgress } from "./order-progress";
import { PaymentRequestList } from "./payment-requests";
import { AnimatedValue } from "./animated-value";
import {
  ORDER_LABELS,
  ORDER_NEXT,
  money,
  serviceDate,
  parseUTC,
} from "@/lib/domain";
import { deliveryTime, displayServiceDate } from "@/lib/preorder-domain";
import {
  earliestAction,
  kitchenResponse,
  orderTiming,
} from "@/lib/order-timing";
const DeliveryMap = dynamic(
  () => import("./delivery-map").then((m) => m.DeliveryMap),
  { ssr: false },
);
const actionLabels: Record<string, string> = {
  PAID: "Nhận đơn",
  ACCEPTED: "Bắt đầu nấu",
  PREPARING: "Bắt đầu giao",
  DELIVERING: "Báo đã giao",
};
export function ChefOrderDetail({
  data,
  reload,
}: {
  data: any;
  reload: () => void;
}) {
  const { user, serverNow, refresh, toast } = useApp(),
    o = data.order;
  const [now, setNow] = useState(serverNow()),
    [busy, setBusy] = useState(false),
    [map, setMap] = useState(false);
  const [sheet, setSheet] = useState<"manual" | "delivered" | "reject" | null>(
      null,
    ),
    [error, setError] = useState(""),
    lock = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [serverNow]);
  const timing = orderTiming(o),
    response = kitchenResponse(o, now),
    next = ORDER_NEXT[o.status],
    at = earliestAction(o, next);
  const paid = ["PAID_AUTO", "PAID_MANUAL"].includes(o.payment_status);
  const canReject =
    ["PLACED", "PAID"].includes(o.status) ||
    (o.status === "ACCEPTED" && Boolean(o.auto_accepted));
  const remaining = Math.max(
    0,
    Math.ceil((parseUTC(o.expires_at).getTime() - now) / 1000),
  );
  const payment =
    ["CANCELLED", "REJECTED", "EXPIRED"].includes(o.status) &&
    ["PENDING", "EXPIRED"].includes(o.payment_status)
      ? "Không cần thanh toán"
      : o.payment_status === "REFUND_PENDING"
        ? "Chờ hoàn tiền"
        : o.payment_status === "REFUNDED_MANUAL"
          ? "Đã hoàn tiền"
          : paid
            ? "Đã thanh toán"
            : o.payment_status === "PARTIAL"
              ? "Chuyển thiếu"
              : o.payment_status === "PAYMENT_REVIEW"
                ? "Cần đối soát"
                : o.payment_reported
                  ? "Khách báo chuyển"
                  : "Chờ thanh toán";
  async function act(action: string, note = "") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await post("orders/" + o.id + "/action", { action, note });
      toast(
        result.refundRequested
          ? "Đã chuyển yêu cầu hoàn tiền."
          : "Đã cập nhật đơn.",
      );
      setSheet(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      reload();
      lock.current = false;
      setBusy(false);
    }
  }
  function mainAction() {
    if (o.status === "DELIVERING") setSheet("delivered");
    else void act(next);
  }
  const suffix = (time: number) =>
    serviceDate(new Date(time)) === serviceDate(new Date(now))
      ? ""
      : " · " + displayServiceDate(serviceDate(new Date(time)));
  return (
    <div className="chef-workspace chef-order-detail">
      <PageTitle title={"#" + o.code} back />
      <section className="chef-detail-timing">
        <div className="chef-card-row">
          <span className="status" data-status={o.status}>
            {o.status === "DELIVERED"
              ? "Chờ khách xác nhận"
              : ORDER_LABELS[o.status]}
          </span>
          <span className="status" data-status={o.payment_status}>
            {payment}
          </span>
        </div>
        <h2>
          {o.was_preorder
            ? "Giao " +
              deliveryTime(o.delivery_starts_at) +
              "–" +
              deliveryTime(o.delivery_ends_at)
            : "Giao theo thời gian chuẩn bị"}
        </h2>
        {o.service_date && <p>{displayServiceDate(o.service_date)}</p>}
        {response?.overdue ? (
          <p className="chef-card-note">
            Khách có thể hủy đơn và yêu cầu hoàn tiền. Hãy gọi khách trước khi
            nấu.
          </p>
        ) : response && now >= response.start ? (
          <p className="chef-card-note">
            Khi bắt đầu nấu, hãy cập nhật đơn. Sau{" "}
            {Math.ceil((response.deadline - now) / 60000)} phút nữa khách có thể
            hủy nếu bếp chưa cập nhật.
          </p>
        ) : null}
        {timing && (
          <p className="chef-time-hint">
            Nấu từ {deliveryTime(new Date(timing.PREPARING).toISOString())} ·
            Xuất phát từ{" "}
            {deliveryTime(new Date(timing.DELIVERING).toISOString())}
          </p>
        )}
        {Boolean(o.early_allowed) && (
          <p className="chef-time-hint">Khách đã đồng ý nhận sớm.</p>
        )}
        {o.status === "PLACED" && (
          <p>
            Chờ tiền · còn {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </p>
        )}
      </section>
      <section className="chef-detail-items">
        <h2>Món cần chuẩn bị</h2>
        {data.items.map((i: any) => (
          <div className="chef-card-row" key={i.id}>
            <strong>
              {i.quantity} × {i.name}
              <ToppingDetails
                items={i.toppings}
                prices
                plain={data.items.some((p: any) => p.toppings?.length)}
              />
            </strong>
            <span>{money(i.quantity * i.unit_price)}</span>
          </div>
        ))}
        {o.note?.trim() && (
          <div className="chef-detail-note">
            <MessageSquareText size={18} />
            <div>
              <b>Ghi chú của khách</b>
              <p>{o.note}</p>
            </div>
          </div>
        )}
        <details className="chef-payment-breakdown">
          <summary>
            <span>
              <Wallet size={16} /> {paid ? "Tổng đã trả" : "Tổng thanh toán"}
            </span>
            <b>
              {money(o.total)} <ChevronDown size={14} />
            </b>
          </summary>
          <div>
            <p>
              Tiền món <b>{money(o.subtotal)}</b>
            </p>
            <p>
              Giảm giá <b>−{money(o.discount)}</b>
            </p>
            <p>
              Phí giao <b>{money(o.delivery_fee)}</b>
            </p>
            <p>
              Đã nhận{" "}
              <b>{money(Number(o.received_amount) || (paid ? o.total : 0))}</b>
            </p>
          </div>
        </details>
        <DeliveryFeeBreakdown value={data.deliveryPricing} />
        {o.payment_status === "PARTIAL" && (
          <Notice error>
            Còn thiếu {money(Math.max(0, o.total - Number(o.received_amount)))}.
            Chờ xác nhận đủ tiền trước khi nấu.
          </Notice>
        )}
        {o.status === "PLACED" && o.automatic_payment > 0 && (
          <Notice>Tự nhận đơn khi SePay xác nhận đủ tiền.</Notice>
        )}
      </section>
      <section className="chef-detail-recipient">
        <div className="chef-card-row">
          <div>
            <h2>{o.recipient}</h2>
            <p>{o.phone}</p>
          </div>
          {o.phone && (
            <a
              className="button secondary"
              href={"tel:" + o.phone.replace(/[^\d+]/g, "")}
            >
              <Phone size={17} />
              Gọi
            </a>
          )}
        </div>
        <p>{o.address}</p>
        <details className="chef-route">
          <summary>
            <MapPin size={17} />
            Tuyến giao <ChevronDown size={15} />
          </summary>
          <p>
            <b>Từ</b> · {o.chef_address}
          </p>
          <p>
            <b>Đến</b> · {o.address}
          </p>
          <p>
            {Number(o.route_distance_km ?? o.distance_km ?? 0).toFixed(1)} km
            {o.route_duration_seconds
              ? " · Khoảng " +
                Math.ceil(o.route_duration_seconds / 60) +
                " phút"
              : ""}
          </p>
          <button className="text-button" onClick={() => setMap(!map)}>
            {map ? "Ẩn bản đồ" : "Xem bản đồ"}
          </button>
          {map && <DeliveryMap order={o} />}
        </details>
      </section>
      {!!data.paymentRequests?.length && (
        <PaymentRequestList
          orderId={o.id}
          values={data.paymentRequests}
          isChef
          canResolve={o.chef_user_id === user?.id}
          onChange={reload}
        />
      )}
      <OrderProgress
        key={o.id}
        status={o.status}
        events={data.events || []}
        confirmedAt={o.payment_confirmed_at}
      />
      {o.status === "DELIVERED" && (
        <Notice>
          Đã báo giao. Khách sẽ được nhắc xác nhận sau một giờ nếu chưa nhận.
        </Notice>
      )}
      {error && !sheet && <Notice error>{error}</Notice>}
      {(next || canReject) && (
        <div className="chef-detail-actions">
          {o.status === "PLACED" && !o.automatic_payment ? (
            <Button
              disabled={busy || !remaining}
              onClick={() => setSheet("manual")}
            >
              <Wallet size={17} />
              Kiểm tra tiền
            </Button>
          ) : (
            next && (
              <Button disabled={busy || at > now} onClick={mainAction}>
                {o.status === "ACCEPTED" ? (
                  <CookingPot size={17} />
                ) : o.status === "PREPARING" ? (
                  <Truck size={17} />
                ) : (
                  <Check size={17} />
                )}
                {busy
                  ? "Đang cập nhật…"
                  : at > now
                    ? (o.status === "ACCEPTED"
                        ? "Nấu từ "
                        : o.status === "PREPARING"
                          ? "Giao từ "
                          : "Báo đã giao từ ") +
                      deliveryTime(new Date(at).toISOString()) +
                      suffix(at)
                    : actionLabels[o.status]}
              </Button>
            )
          )}
          {canReject && (
            <button
              type="button"
              className="text-button chef-other-actions"
              disabled={busy}
              onClick={() => setSheet("reject")}
            >
              <MoreHorizontal size={16} />
              Thao tác khác
            </button>
          )}
        </div>
      )}
      {sheet && (
        <ChefSheet
          title={
            sheet === "manual"
              ? "Xác nhận tiền vào"
              : sheet === "delivered"
                ? "Xác nhận đã giao"
                : "Từ chối đơn"
          }
          onClose={() => {
            if (!busy) {
              setSheet(null);
              setError("");
            }
          }}
        >
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act(
                sheet === "manual"
                  ? "ACCEPTED"
                  : sheet === "delivered"
                    ? "DELIVERED"
                    : "REJECTED",
                String(f.get("reason") || ""),
              );
            }}
          >
            <p>
              Đơn <b>#{o.code}</b> · {o.recipient}
            </p>
            {sheet === "manual" ? (
              <>
                <p>
                  Kiểm tra <b>{money(o.total)}</b> đã thực nhận trong ngân hàng.
                </p>
                <p>
                  Nội dung <b>{o.transfer_content}</b>
                </p>
                <label className="label-checkbox">
                  <input type="checkbox" required />
                  Tôi đã kiểm tra và nhận đủ tiền
                </label>
              </>
            ) : sheet === "delivered" ? (
              <>
                <p>
                  Báo đã giao cho <b>{o.recipient}</b> tại {o.address}?
                </p>
                <p className="muted small">
                  Khách sẽ nhận thông báo xác nhận đã nhận món.
                </p>
              </>
            ) : (
              <>
                <Notice error>
                  {paid || Number(o.received_amount) > 0
                    ? "Từ chối sẽ tạo yêu cầu hoàn tiền " +
                      money(Number(o.received_amount) || o.total) +
                      ". Bạn cần liên hệ khách và gửi bằng chứng giải quyết."
                    : "Đơn sẽ bị từ chối và trả lại số suất."}
                </Notice>
                <label className="field">
                  <span>Lý do từ chối</span>
                  <textarea
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                  />
                </label>
              </>
            )}
            {error && <Notice error>{error}</Notice>}
            <Button type="submit" disabled={busy}>
              {busy
                ? "Đang xử lý…"
                : sheet === "manual"
                  ? "Đã nhận đủ tiền"
                  : sheet === "delivered"
                    ? "Báo đã giao"
                    : paid
                      ? "Từ chối và xử lý hoàn tiền"
                      : "Từ chối đơn"}
            </Button>
          </form>
        </ChefSheet>
      )}
    </div>
  );
}
