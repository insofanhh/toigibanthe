"use client";
import { ToppingDetails } from "./topping-choice";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronRight,
  CookingPot,
  ListFilter,
  LoaderCircle,
  MessageSquareText,
  Search,
  TriangleAlert,
} from "lucide-react";
import { Link } from "./page-motion";
import { useLoad, Notice, Empty } from "./app";
import { post, useApp } from "./providers";
import { ChefSheet } from "./chef-sheet";
import { AppDateInput } from "./app-date-input";
import { AppSelect } from "./app-select";
import { AnimatedValue } from "./animated-value";
import {
  money,
  parseUTC,
  ORDER_LABELS,
  PAYMENT_REQUEST_STATUSES,
} from "@/lib/domain";
import { deliveryTime, displayServiceDate } from "@/lib/preorder-domain";
import { earliestAction, kitchenResponse } from "@/lib/order-timing";
import { ChefPreparationSummary } from "./preorder-settings";
import { shiftServiceDate } from "@/lib/preorder-domain";

export const chefFilters = [
  ["needs", "Cần làm"],
  ["preorder", "Đặt trước"],
  ["history", "Lịch sử"],
  ["all", "Tất cả"],
  ["active", "Đang xử lý"],
  ["payment", "Chờ tiền"],
  ["paid", "Chờ nhận"],
  ["upcoming", "Bếp đã nhận"],
  ["preparing", "Đang nấu"],
  ["delivering", "Đang giao"],
  ["delivered", "Chờ khách xác nhận"],
  ["completed", "Hoàn thành"],
  ["refunds", "Đối soát / hoàn tiền"],
] as const;
export const shortDate = (date: string) => displayServiceDate(date).slice(0, 5);
export function useChefWork(enabled = true) {
  const { revision, serverNow, serverDate } = useApp(),
    params = useSearchParams();
  const query = new URLSearchParams();
  for (const k of ["filter", "q", "date", "page"])
    if (params.get(k)) query.set(k, params.get(k)!);
  if (params.get("tab") !== "orders") {
    query.delete("filter");
    query.delete("q");
    query.delete("date");
    query.delete("page");
  }
  const result = useLoad(
    enabled ? "chef/workspace?" + query.toString() : null,
    [revision, serverDate],
  );
  const boundary = result.data?.nextBoundary;
  useEffect(() => {
    if (!enabled) return;
    const reload = () => {
      if (document.visibilityState === "visible") result.revalidate();
    };
    const timer = setInterval(reload, 30000);
    const remaining = boundary
      ? parseUTC(boundary).getTime() - serverNow()
      : null;
    const timeout =
      remaining !== null
        ? setTimeout(
            result.reload,
            Math.min(2147483647, Math.max(300, remaining + 150)),
          )
        : undefined;
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(timer);
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("focus", reload);
    };
  }, [enabled, boundary, result.reload, result.revalidate, serverNow]);
  return result;
}
export function ChefRefundAlert({ data }: { data: any }) {
  if (!data?.refunds?.length) return null;
  const held = data.refunds.filter((r: { held: number }) => r.held).length;
  const open = data.refunds.filter((r: any) => r.status === "OPEN").length;
  return (
    <Link
      className="chef-alert"
      href="/chef?tab=orders&filter=refunds"
      scroll={false}
    >
      <TriangleAlert size={18} />
      <span>
        <b>{data.refunds.length} yêu cầu đối soát / hoàn tiền</b>
        <small>
          {held
            ? held + " khoản quá hạn cần được duyệt"
            : open
              ? open + " chờ bếp xử lý"
              : "Chờ hệ thống duyệt"}
        </small>
      </span>
      <ChevronRight size={17} />
    </Link>
  );
}
export function ChefOrderCard({
  order: o,
  onChange,
}: {
  order: any;
  onChange: () => void;
}) {
  const { serverDate, serverNow, toast, refresh } = useApp(),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  const earliest = earliestAction(o, "PREPARING"),
    response = kitchenResponse(o, serverNow()),
    ready = earliest <= serverNow();
  const overdue =
    Boolean(o.delivery_ends_at) &&
    parseUTC(o.delivery_ends_at).getTime() < serverNow() &&
    ["ACCEPTED", "PREPARING", "DELIVERING"].includes(o.status);
  const quick =
    o.status === "ACCEPTED" &&
    ready &&
    !response?.overdue &&
    !overdue &&
    ["PAID_AUTO", "PAID_MANUAL"].includes(o.payment_status) &&
    !o.note?.trim() &&
    !o.payment_request_status &&
    Number(o.dish_count) === 1;
  async function cook() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await post("orders/" + o.id + "/action", { action: "PREPARING" });
      refresh();
      toast("Đã bắt đầu nấu.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      onChange();
      lock.current = false;
      setBusy(false);
    }
  }
  const past = ["COMPLETED", "CANCELLED", "REJECTED", "EXPIRED"].includes(
    o.status,
  );
  const window = o.delivery_starts_at && o.delivery_ends_at;
  const date =
    o.service_date === serverDate
      ? "Hôm nay"
      : o.service_date
        ? displayServiceDate(o.service_date)
        : "";
  return (
    <article className={`chef-order-card ${quick ? "can-cook" : ""}`}>
      <Link className="chef-order-open" href={"/chef?tab=orders&order=" + o.id}>
        <div className="chef-card-row">
          <span
            className="status"
            data-status={
              o.status === "ACCEPTED" && ready ? "COOK_READY" : o.status
            }
          >
            {o.status === "DELIVERED"
              ? "Chờ khách xác nhận"
              : o.status === "ACCEPTED" && ready && !past
                ? response?.overdue
                  ? "Phản hồi chậm"
                  : "Đến giờ nấu"
                : o.status === "PREPARING"
                  ? "Đang nấu"
                  : ORDER_LABELS[o.status]}
          </span>
          <strong className="chef-delivery-time">
            {window
              ? (o.service_date !== serverDate ? date + " · " : "") +
                "Giao " +
                deliveryTime(o.delivery_starts_at) +
                "–" +
                deliveryTime(o.delivery_ends_at)
              : "Giao ngay"}
          </strong>
        </div>
        <div className="chef-card-row">
          <strong className="chef-dish-title">
            {o.portions?.some((p: any) => p.toppings?.length)
              ? o.item_quantity + " phần"
              : o.dish_count === 1
                ? o.item_quantity + " × " + (o.dish_names?.[0] || "Món đã đặt")
                : o.item_quantity + " phần · " + o.dish_count + " món"}
          </strong>
          <strong className="chef-card-money">
            <AnimatedValue>{money(o.total)}</AnimatedValue>
          </strong>
        </div>
        {o.portions?.some((p: any) => p.toppings?.length) && (
          <div className="top-portions">
            {o.portions.map((p: any, i: number) => (
              <div key={i}>
                {p.quantity} × {p.name}
                <ToppingDetails items={p.toppings} plain />
              </div>
            ))}
          </div>
        )}
        <div className="chef-card-row chef-secondary">
          <span>
            {o.recipient || "Khách"} ·{" "}
            <span className="chef-order-code">#{o.code}</span>
          </span>
          <span>
            {["PAID_AUTO", "PAID_MANUAL"].includes(o.payment_status) ? (
              <>
                <Check size={13} /> Đã trả
              </>
            ) : o.payment_reported ? (
              "Khách báo chuyển"
            ) : o.payment_status === "PARTIAL" ? (
              "Chuyển thiếu"
            ) : o.payment_status === "PAYMENT_REVIEW" ? (
              "Cần đối soát"
            ) : (
              ""
            )}
          </span>
        </div>
        {o.note?.trim() && (
          <p className="chef-card-note">
            <MessageSquareText size={14} />
            {o.note}
          </p>
        )}
        {response?.overdue && !overdue && (
          <p className="chef-card-note">
            <TriangleAlert size={14} /> Khách có thể hủy · Gọi khách trước khi
            nấu
          </p>
        )}
        {overdue && (
          <p className="chef-card-note">
            <TriangleAlert size={14} />
            Quá khung giao · Liên hệ khách
          </p>
        )}
        {o.status === "ACCEPTED" && !ready && (
          <p className="chef-time-hint">
            <CalendarDays size={14} />
            Nấu từ {deliveryTime(new Date(earliest).toISOString())}
            {o.service_date !== serverDate ? " · " + date : ""}
          </p>
        )}
        {o.payment_request_status && (
          <span
            className="status order-request-status"
            data-status={o.payment_request_status}
          >
            {o.payment_request_kind === "REFUND" ? "Hoàn tiền" : "Đối soát"} ·{" "}
            {PAYMENT_REQUEST_STATUSES[o.payment_request_status]}
          </span>
        )}
      </Link>
      {quick ? (
        <button
          type="button"
          className="button chef-quick-action"
          disabled={busy}
          onClick={() => void cook()}
        >
          {busy ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <CookingPot size={17} />
          )}
          Bắt đầu nấu
        </button>
      ) : (
        <Link
          className="chef-order-more"
          href={"/chef?tab=orders&order=" + o.id}
        >
          Xem đơn <ChevronRight size={16} />
        </Link>
      )}
    </article>
  );
}
export function ChefOrderList({
  work,
}: {
  work: ReturnType<typeof useChefWork>;
}) {
  const { data, error, reload, loading } = work,
    { serverDate } = useApp(),
    params = useSearchParams(),
    router = useRouter(),
    [open, setOpen] = useState(false);
  const raw = params.get("filter") || "needs",
    filter = chefFilters.some(([k]) => k === raw) ? raw : "needs";
  const summaries = useLoad(
    filter === "preorder" ? "chef/schedules?date=" + serverDate : null,
    [],
  );
  const tomorrow = shiftServiceDate(serverDate, 1);
  const tomorrowSummary = useLoad(
    filter === "preorder" ? "chef/schedules?date=" + tomorrow : null,
    [],
  );
  const group =
    filter === "preorder"
      ? "preorder"
      : ["history", "delivered", "completed"].includes(filter)
        ? "history"
        : "needs";
  function href(key: string) {
    return "/chef?tab=orders&filter=" + key;
  }
  return (
    <>
      <nav className="chef-primary-tabs" aria-label="Nhóm đơn">
        {[
          ["needs", "Cần làm"],
          ["preorder", "Đặt trước"],
          ["history", "Lịch sử"],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={href(key)}
            scroll={false}
            aria-current={key === group ? "page" : undefined}
          >
            {label}{" "}
            {!!data?.counts?.[key] && (
              <span>
                <AnimatedValue>{data.counts[key]}</AnimatedValue>
              </span>
            )}
          </Link>
        ))}
      </nav>
      <ChefRefundAlert data={data} />
      {filter === "preorder" && (
        <details className="chef-prep-summary">
          <summary>
            <CalendarDays size={17} />
            Số suất đã đặt theo khung <span>Hôm nay và ngày mai</span>
          </summary>
          {[summaries, tomorrowSummary].map((r, i) => (
            <div key={i}>
              {r.error ? (
                <Notice error>{r.error}</Notice>
              ) : r.data ? (
                <ChefPreparationSummary
                  date={i ? tomorrow : serverDate}
                  summary={r.data.summary}
                />
              ) : (
                <p>Đang tổng hợp…</p>
              )}
            </div>
          ))}
        </details>
      )}
      <div className="chef-list-heading">
        <span>
          {params.get("date")
            ? displayServiceDate(params.get("date")!)
            : "Theo thời gian xử lý"}
          {filter !== group
            ? " · " + chefFilters.find(([k]) => k === filter)?.[1]
            : ""}
        </span>
        <button
          type="button"
          className="chef-filter-button"
          onClick={() => setOpen(true)}
        >
          <ListFilter size={17} />
          Lọc
          {data?.counts?.payment > 0 && (
            <small>{data.counts.payment} chờ tiền</small>
          )}
        </button>
      </div>
      {(params.get("q") || params.get("date")) && (
        <p className="chef-filter-summary">
          {params.get("q") && "Tìm “" + params.get("q") + "” · "}
          {data?.total ?? "…"} đơn{" "}
          <Link href={href(group)} scroll={false}>
            Xóa lọc
          </Link>
        </p>
      )}
      {error && (
        <Notice error>
          Chưa đồng bộ được dữ liệu. <button onClick={reload}>Thử lại</button>
        </Notice>
      )}
      {!data && loading ? (
        <div className="loading">
          <LoaderCircle className="spin" />
          Đang tải đơn…
        </div>
      ) : data?.orders?.length ? (
        <>
          <div className="chef-orders-list">
            {data.orders.map((o: any) => (
              <ChefOrderCard key={o.id} order={o} onChange={reload} />
            ))}
          </div>
          <div className="chef-pagination">
            <span>
              {data.total} đơn · Trang {data.page}/
              {Math.max(1, Math.ceil(data.total / data.pageSize))}
            </span>
            <div>
              {[
                [-1, "Trước"],
                [1, "Tiếp"],
              ].map(([offset, label]) => (
                <button
                  key={label}
                  type="button"
                  disabled={
                    loading ||
                    (offset === -1
                      ? data.page <= 1
                      : data.page * data.pageSize >= data.total)
                  }
                  onClick={() => {
                    const q = new URLSearchParams(params.toString());
                    q.set("page", String(data.page + Number(offset)));
                    router.push("/chef?" + q.toString(), { scroll: false });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        !error && (
          <Empty
            title={
              filter === "needs"
                ? "Chưa có việc cần làm"
                : "Chưa có đơn phù hợp"
            }
            body={
              filter === "needs"
                ? "Đơn đến giờ nấu sẽ tự hiện ở đây. Xem lịch trong Đặt trước."
                : undefined
            }
          />
        )
      )}
      {filter === "preorder" && (
        <p className="muted small">Đơn đến giờ nấu cũng có trong Cần làm.</p>
      )}
      {open && (
        <ChefSheet title="Lọc đơn hàng" onClose={() => setOpen(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                q = new URLSearchParams({
                  tab: "orders",
                  filter: String(f.get("filter") || "needs"),
                });
              for (const k of ["q", "date"])
                if (f.get(k)) q.set(k, String(f.get(k)));
              router.push("/chef?" + q.toString(), { scroll: false });
              setOpen(false);
            }}
          >
            <label className="field">
              <span>
                <Search size={15} /> Mã đơn hoặc tên người nhận
              </span>
              <input
                name="q"
                defaultValue={params.get("q") || ""}
                placeholder="Tìm đơn hàng"
                maxLength={100}
              />
            </label>
            <label className="field">
              <span>Trạng thái</span>
              <AppSelect name="filter" defaultValue={filter}>
                {chefFilters.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </AppSelect>
            </label>
            <label className="field">
              <span>Ngày giao · Để trống để xem mọi ngày</span>
              <AppDateInput
                name="date"
                defaultValue={params.get("date") || ""}
              />
            </label>
            <button className="button" type="submit">
              Áp dụng
            </button>
          </form>
        </ChefSheet>
      )}
    </>
  );
}
