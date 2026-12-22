"use client";
import { AnimatedValue } from "./animated-value";
import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Settings } from "lucide-react";
import { useApp, post } from "./providers";
import {
  PageTitle,
  NeedLogin,
  Notice,
  PageLoading,
  NotificationList,
  useLoad,
} from "./app";
import { Link } from "./page-motion";
export function CustomerNotifications() {
  const { user, revision, refresh, markNotificationRead, toast } = useApp(),
    params = useSearchParams(),
    router = useRouter(),
    opening = useRef(""),
    [busy, setBusy] = useState(false);
  const { data, error, reload } = useLoad(user ? "notifications" : null, [
    revision,
  ]);
  const counts = data?.unreadCounts || { news: 0, order: 0, promotion: 0 };
  const requested = params.get("tab"),
    tab = ["news", "order", "promotion"].includes(requested || "")
      ? requested!
      : counts.order
        ? "order"
        : "news";
  function choose(value: string) {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", value);
    window.history.replaceState(null, "", u.pathname + u.search);
  }
  useEffect(() => {
    if (data && !requested && !params.get("open")) choose(tab);
  }, [data, requested, tab, params]);
  useEffect(() => {
    const id = params.get("open");
    if (!id || !data || opening.current === id) return;
    const n = data.notifications.find((n: any) => n.id === id);
    if (!n) return;
    opening.current = id;
    const u = new URL(window.location.href);
    u.searchParams.set(
      "tab",
      ["order", "promotion"].includes(n.category) ? n.category : "news",
    );
    u.searchParams.delete("open");
    window.history.replaceState(null, "", u.pathname + u.search);
    void markNotificationRead(id)
      .then(() => {
        if (
          typeof n.href === "string" &&
          n.href.startsWith("/") &&
          !n.href.startsWith("//") &&
          !/[\\\u0000-\u001f]/.test(n.href)
        )
          router.push(n.href, { transitionTypes: ["page-forward"] });
      })
      .catch((e) => toast(e.message));
  }, [data, params, markNotificationRead, router, toast]);
  if (!user) return <NeedLogin />;
  return (
    <div className="user-notifications">
      <PageTitle title="Thông báo">
        <Link
          href="/me/settings"
          className="icon-button"
          aria-label="Cài đặt thông báo"
        >
          <Settings size={20} />
        </Link>
      </PageTitle>
      <div className="user-tabs" aria-label="Loại thông báo">
        {[
          ["order", "Đơn hàng"],
          ["news", "Tin tức"],
          ["promotion", "Ưu đãi"],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => choose(key)}
            className={tab === key ? "selected" : ""}
            aria-pressed={tab === key}
          >
            {label}
            {counts[key] > 0 && (
              <span className="user-unread">
                <AnimatedValue>{counts[key]}</AnimatedValue>
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="user-inbox-actions">
        <span className="muted small">{counts[tab]} chưa đọc</span>
        <button
          className="text-button"
          disabled={busy || !data || !Object.values(counts).some(Boolean)}
          onClick={async () => {
            setBusy(true);
            try {
              await post("notifications", {});
              refresh();
              reload();
            } catch (e) {
              toast((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Đọc tất cả
        </button>
      </div>
      {error && (
        <Notice error>
          {error}
          <button onClick={reload}>Thử lại</button>
        </Notice>
      )}
      {!data && !error ? (
        <PageLoading />
      ) : (
        data && (
          <NotificationList
            list={data.notifications.filter((n: any) =>
              tab === "news"
                ? !["order", "promotion"].includes(n.category)
                : n.category === tab,
            )}
          />
        )
      )}
      {tab === "promotion" && (
        <Link className="text-button" href="/offers">
          Xem món giảm giá
        </Link>
      )}
    </div>
  );
}
