"use client";
import { AnimatedValue } from "./animated-value";
import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import {
  useLoad,
  PageTitle,
  NeedLogin,
  Notice,
  PageLoading,
  Empty,
  OrderCard,
} from "./app";
import { Link } from "./page-motion";
import { useApp } from "./providers";
export function CustomerOrders() {
  const { user, revision, serverNow } = useApp(),
    params = useSearchParams();
  const tab = params.get("tab"),
    page = params.get("page") || "1";
  const { data, error, reload } = useLoad(
    user
      ? "orders/list?" + new URLSearchParams({ ...(tab ? { tab } : {}), page })
      : null,
    [revision],
  );
  useEffect(() => {
    if (!user) return;
    const tick = () => {
      if (document.visibilityState === "visible") reload();
    };
    const timer = setInterval(tick, 30000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [user?.id, reload]);
  const boundary = data?.orders
    .filter((o: any) => o.scheduled_opens_at)
    .map((o: any) => Date.parse(o.scheduled_opens_at.replace(" ", "T") + "Z"))
    .filter((t: number) => t > serverNow())
    .sort((a: number, b: number) => a - b)[0];
  useEffect(() => {
    if (!boundary) return;
    const t = setTimeout(
      reload,
      Math.min(2147483647, Math.max(0, boundary - serverNow() + 100)),
    );
    return () => clearTimeout(t);
  }, [boundary, reload, serverNow]);
  if (!user) return <NeedLogin />;
  const active = data?.tab || tab || "current";
  return (
    <div className="user-orders">
      <PageTitle title="Đơn hàng" />
      <div className="user-tabs" aria-label="Nhóm đơn hàng">
        {[
          ["current", "Đang đặt"],
          ["preorder", "Đặt trước"],
          ["history", "Lịch sử"],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={"/orders?tab=" + key}
            className={active === key ? "selected" : ""}
            aria-current={active === key ? "page" : undefined}
          >
            {label}
            {data && (
              <span>
                <AnimatedValue>{data.counts[key]}</AnimatedValue>
              </span>
            )}
          </Link>
        ))}
      </div>
      {error && (
        <Notice error>
          {error} <button onClick={reload}>Thử lại</button>
        </Notice>
      )}
      {!data && !error ? (
        <PageLoading />
      ) : data?.orders.length ? (
        <div className="user-order-list">
          {data.orders.map((o: any) => (
            <OrderCard
              key={o.id}
              order={o}
              reorder={o.status === "COMPLETED"}
            />
          ))}
        </div>
      ) : (
        data && (
          <Empty
            title={
              active === "history"
                ? "Chưa có lịch sử đơn"
                : active === "preorder"
                  ? "Chưa có đơn đặt trước"
                  : "Chưa có đơn đang đặt"
            }
            body="Các đơn của bạn sẽ xuất hiện tại đây."
          >
            <Link href="/" className="button">
              Chọn món
            </Link>
          </Empty>
        )
      )}
      {data && data.total > data.pageSize && (
        <div className="user-pagination">
          {data.page > 1 ? (
            <Link href={"/orders?tab=" + active + "&page=" + (data.page - 1)}>
              Trang trước
            </Link>
          ) : (
            <span />
          )}
          <span>
            {data.page} / {Math.ceil(data.total / data.pageSize)}
          </span>
          {data.page * data.pageSize < data.total ? (
            <Link href={"/orders?tab=" + active + "&page=" + (data.page + 1)}>
              Trang sau
            </Link>
          ) : (
            <span />
          )}
        </div>
      )}
    </div>
  );
}
