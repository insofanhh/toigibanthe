"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Bell,
  ShoppingBag,
  CalendarClock,
  CircleCheck,
  CircleAlert,
  Settings,
  ChevronRight,
  Timer,
  LoaderCircle,
} from "lucide-react";
import { Link } from "./page-motion";
import { useApp, post, request } from "./providers";
import { PageTitle, NeedLogin, Notice, PageLoading, useLoad } from "./app";
import { ChefRefundAlert } from "./chef-orders";
import { AnimatedValue } from "./animated-value";
import {
  emptyInboxCounts,
  notificationGroup,
  type InboxScope,
} from "@/lib/notification-domain";
import { parseUTC, money } from "@/lib/domain";

type Entry = {
  id: string;
  category: string;
  scope: string;
  event_type: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  is_read: number;
  image_url?: string;
  order_code?: string;
  order_total?: number;
  order_quantity?: number;
  order_recipient?: string;
  chef_name?: string;
};
type Page = {
  notifications: Entry[];
  opened?: Entry;
  unreadCounts: ReturnType<typeof emptyInboxCounts>;
  hasMore: boolean;
  nextCursor: string | null;
};
function appearance(n: Entry) {
  if (n.event_type.startsWith("REFUND") || n.event_type === "PAYMENT_REVIEW")
    return { Icon: CircleAlert, tone: "danger" };
  if (n.event_type === "PREORDER_REMINDER")
    return { Icon: Timer, tone: "warning" };
  if (n.event_type === "ORDER_PAID")
    return { Icon: CircleCheck, tone: "success" };
  if (n.event_type.startsWith("PREORDER"))
    return { Icon: CalendarClock, tone: "purple" };
  return {
    Icon: n.category === "order" ? ShoppingBag : Bell,
    tone: n.category === "order" ? "info" : "neutral",
  };
}
function dayLabel(value: string, now: number) {
  const date = (t: number) =>
    new Date(t).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const time = parseUTC(value).getTime();
  return date(time) === date(now)
    ? "Hôm nay"
    : date(time) === date(now - 86400000)
      ? "Hôm qua"
      : "Trước đó";
}
function relative(value: string, now: number) {
  const delta = Math.max(0, now - parseUTC(value).getTime());
  return delta < 60000
    ? "Vừa xong"
    : delta < 3600000
      ? Math.floor(delta / 60000) + " phút trước"
      : delta < 86400000
        ? Math.floor(delta / 3600000) + " giờ trước"
        : parseUTC(value).toLocaleDateString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh",
          });
}
type ExtraPage = {
  key: string;
  items: Entry[];
  cursor: string | null;
  hasMore: boolean;
  head?: string;
};
const inboxPages = new Map<string, ExtraPage>();
function remember(page: ExtraPage) {
  inboxPages.set(page.key, page);
  if (inboxPages.size > 24) inboxPages.delete(inboxPages.keys().next().value!);
  return page;
}
export function ScopedNotifications({ scope }: { scope: "customer" | "chef" }) {
  const {
    user,
    chef,
    revision,
    refresh,
    markNotificationRead,
    toast,
    serverNow,
  } = useApp();
  const params = useSearchParams(),
    router = useRouter(),
    isChef = scope === "chef";
  const allowed =
    !!user &&
    (!isChef ||
      (chef?.status === "approved" && ["chef", "admin"].includes(user!.role)));
  const tabs = isChef
    ? [
        ["order", "Đơn hàng"],
        ["reconciliation", "Đối soát"],
        ["system", "Hệ thống"],
      ]
    : [
        ["order", "Đơn hàng"],
        ["news", "Tin tức"],
        ["promotion", "Ưu đãi"],
      ];
  const tab = tabs.some(([key]) => key === params.get("tab"))
    ? params.get("tab")!
    : "order";
  const open = params.get("open");
  const api =
    "notifications?scope=" +
    scope +
    "&tab=" +
    tab +
    (open ? "&open=" + encodeURIComponent(open) : "");
  const { data, error, reload, revalidate } = useLoad<Page>(
    allowed ? api : null,
    [revision],
  );
  const { data: alerts } = useLoad(
    isChef && allowed ? "chef/workspace?filter=needs" : null,
    [revision],
  );
  const [extra, setExtra] = useState<ExtraPage | null>(null);
  const [busy, setBusy] = useState(false),
    [loadingMore, setLoadingMore] = useState(false),
    [readIds, setReadIds] = useState<Set<string>>(new Set());
  const leaving = useRef(false);
  const moreLock = useRef(false),
    sentinel = useRef<HTMLDivElement>(null);
  const opening = useRef(new Set<string>()),
    handled = useRef(""),
    identity = useRef("");
  const [clock, setClock] = useState(serverNow);
  const key = (user?.id || "") + ":" + scope + ":" + tab;
  identity.current = key;
  const counts = data?.unreadCounts || emptyInboxCounts();
  const pages = extra?.key === key ? extra : inboxPages.get(key) || null;
  const list = [...(data?.notifications || []), ...(pages?.items || [])]
    .filter((n, i, a) => a.findIndex((v) => v.id === n.id) === i)
    .map((n) => (readIds.has(n.id) ? { ...n, is_read: 1 } : n))
    .sort(
      (a, b) =>
        b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
    );
  const hasMore = pages ? pages.hasMore : data?.hasMore,
    cursor = pages ? pages.cursor : data?.nextCursor;
  useEffect(() => {
    const interval = setInterval(revalidate, 30000);
    window.addEventListener("focus", revalidate);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", revalidate);
    };
  }, [revalidate]);
  useEffect(() => {
    const id = setInterval(() => setClock(serverNow()), 60000);
    return () => clearInterval(id);
  }, [serverNow]);
  useEffect(() => {
    setReadIds(new Set());
  }, [key]);
  useEffect(() => {
    if (!data) return;
    const storageKey = "inbox-scroll:" + key;
    const y = Number(sessionStorage.getItem(storageKey) || 0);
    let nextFrame = 0;
    const id = requestAnimationFrame(() => {
      nextFrame = requestAnimationFrame(() => window.scrollTo(0, y));
    });
    const save = () => {
      if (!leaving.current)
        sessionStorage.setItem(storageKey, String(window.scrollY));
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      cancelAnimationFrame(id);
      cancelAnimationFrame(nextFrame);
      window.removeEventListener("scroll", save);
    };
  }, [key, !!data]);
  useEffect(() => {
    if (!data) return;
    const cached = inboxPages.get(key);
    const head = data.notifications[0]?.id;
    const changedHead = !!cached && cached.head !== head;
    const page = remember({
      key,
      items: [...data.notifications, ...(cached?.items || [])].filter(
        (n, i, a) => a.findIndex((v) => v.id === n.id) === i,
      ),
      cursor: changedHead
        ? data.nextCursor
        : (cached?.cursor ?? data.nextCursor),
      hasMore: changedHead
        ? data.hasMore
        : cached
          ? cached.hasMore
          : data.hasMore,
      head,
    });
    setExtra(page);
    let cancelled = false;
    const older = page.items.filter(
      (n) => !data.notifications.some((first) => first.id === n.id),
    );
    if (older.length)
      void (async () => {
        const states = new Map<string, number>();
        for (let i = 0; i < older.length; i += 100) {
          const response = await post("notifications/status?scope=" + scope, {
            ids: older.slice(i, i + 100).map((n) => n.id),
          });
          for (const n of response.notifications) states.set(n.id, n.is_read);
        }
        if (cancelled || identity.current !== key) return;
        setExtra((old) => {
          if (old?.key !== key) return old;
          return remember({
            ...old,
            items: old.items.map((n) =>
              states.has(n.id) ? { ...n, is_read: states.get(n.id)! } : n,
            ),
          });
        });
      })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [data, key, scope]);
  useEffect(() => {
    if (!hasMore || !sentinel.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          void more();
        }
      },
      { rootMargin: "150px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [cursor, hasMore, key]);
  function choose(value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", value);
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url.pathname + url.search);
  }
  async function visit(n: Entry) {
    if (opening.current.has(n.id)) return;
    opening.current.add(n.id);
    const willNavigate = n.href.split("?")[0] !== window.location.pathname;
    if (willNavigate) {
      sessionStorage.setItem("inbox-scroll:" + key, String(window.scrollY));
      leaving.current = true;
    }
    try {
      // Pin this group before navigating so Back returns to the same inbox.
      const url = new URL(window.location.href);
      url.searchParams.set("tab", notificationGroup(n, scope));
      url.searchParams.delete("open");
      window.history.replaceState(null, "", url.pathname + url.search);
      await markNotificationRead(n.id);
      setReadIds((ids) => new Set([...ids, n.id]));
      if (n.href.split("?")[0] !== url.pathname)
        router.push(n.href, { transitionTypes: ["page-forward"] });
    } catch (e) {
      leaving.current = false;
      toast((e as Error).message);
    } finally {
      opening.current.delete(n.id);
    }
  }
  useEffect(() => {
    if (!open || !data || handled.current === open) return;
    const n = data.opened;
    if (!n) {
      handled.current = open;
      toast("Thông báo không còn khả dụng trong mục này.");
      return;
    }
    handled.current = open;
    void visit(n);
  }, [open, data]); // The opened row is fetched separately, including older pages.
  useEffect(() => {
    if (!params.get("tab") && !open && data) choose(tab);
  }, [params, open, data, tab]);
  async function more() {
    if (!cursor || moreLock.current) return;
    moreLock.current = true;
    const currentKey = key;
    setLoadingMore(true);
    try {
      const page = await request<Page>(
        "notifications?scope=" +
          scope +
          "&tab=" +
          tab +
          "&cursor=" +
          encodeURIComponent(cursor),
      );
      if (identity.current !== currentKey) return;
      setExtra((old) =>
        remember({
          key: currentKey,
          head:
            old?.key === currentKey
              ? old.head
              : inboxPages.get(currentKey)?.head,
          items: [
            ...(old?.key === currentKey
              ? old.items
              : inboxPages.get(currentKey)?.items || []),
            ...page.notifications,
          ],
          cursor: page.nextCursor,
          hasMore: page.hasMore,
        }),
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      moreLock.current = false;
      setLoadingMore(false);
    }
  }
  if (!user) return <NeedLogin />;
  if (!allowed)
    return (
      <Notice error>
        Bếp chưa được duyệt hoặc đang tạm ngưng.{" "}
        <Link href="/notifications">Thông báo cá nhân</Link>
      </Notice>
    );
  return (
    <div
      className={
        isChef
          ? "chef-workspace chef-notifications scoped-inbox"
          : "user-notifications scoped-inbox"
      }
    >
      <PageTitle title={isChef ? "Thông báo bếp" : "Thông báo"}>
        <Link
          href={isChef ? "/chef?tab=settings" : "/me/settings"}
          className="icon-button"
          aria-label="Cài đặt thông báo"
        >
          <Settings size={20} />
        </Link>
      </PageTitle>
      {isChef && <ChefRefundAlert data={alerts} />}
      <div className="inbox-tabs" aria-label="Loại thông báo">
        {tabs.map(([value, label]) => (
          <button
            key={value}
            className={tab === value ? "selected" : ""}
            aria-pressed={tab === value}
            onClick={() => choose(value)}
          >
            {label}
            {counts[value as keyof typeof counts] > 0 && (
              <span className="inbox-count">
                <AnimatedValue>
                  {counts[value as keyof typeof counts]}
                </AnimatedValue>
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="user-inbox-actions">
        <span className="muted small">
          {counts[tab as keyof typeof counts]} chưa đọc
        </span>
        <button
          className="text-button"
          disabled={busy || !data || !counts[tab as keyof typeof counts]}
          onClick={async () => {
            setBusy(true);
            try {
              await post(
                "notifications/read-all?scope=" + scope + "&tab=" + tab,
                {},
              );
              setReadIds((ids) => new Set([...ids, ...list.map((n) => n.id)]));
              refresh();
              reload();
            } catch (e) {
              toast((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Đang cập nhật…" : "Đọc tất cả"}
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
      ) : list.length ? (
        <div className="inbox-list">
          {list.map((n, i) => {
            const { Icon, tone } = appearance(n),
              day = dayLabel(n.created_at, clock);
            return (
              <div key={n.id}>
                {(i === 0 ||
                  dayLabel(list[i - 1].created_at, clock) !== day) && (
                  <h2 className="inbox-day">{day}</h2>
                )}
                <Link
                  className={"inbox-entry " + (!n.is_read ? "unread" : "")}
                  href={n.href}
                  onNavigate={(e) => {
                    e.preventDefault();
                    void visit(n);
                  }}
                >
                  <span className="inbox-symbol" data-tone={tone}>
                    {n.image_url ? (
                      <img src={n.image_url} alt="" loading="lazy" />
                    ) : (
                      <Icon size={20} />
                    )}
                  </span>
                  <div className="inbox-copy">
                    <div className="inbox-entry-top">
                      <strong>{n.title}</strong>
                      <time
                        dateTime={parseUTC(n.created_at).toISOString()}
                        title={parseUTC(n.created_at).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                        })}
                      >
                        {relative(n.created_at, clock)}
                      </time>
                    </div>
                    <p>{n.body}</p>
                    {isChef && n.order_recipient && (
                      <small>
                        {n.order_recipient}
                        {n.order_quantity
                          ? " · " + n.order_quantity + " phần"
                          : ""}
                        <br />
                      </small>
                    )}
                    {n.order_code && (
                      <small>
                        {!isChef && n.chef_name ? n.chef_name + " · " : ""}#
                        {n.order_code}
                        {n.order_total != null
                          ? " · " + money(n.order_total)
                          : ""}
                      </small>
                    )}
                  </div>
                  <span className="inbox-end">
                    {!n.is_read && <i />}
                    <ChevronRight size={15} />
                  </span>
                </Link>
              </div>
            );
          })}
        </div>
      ) : (
        data && (
          <div className="quiet-empty">
            <Bell size={24} />
            <p>
              Chưa có thông báo{" "}
              {tab === "order"
                ? "đơn hàng"
                : tab === "reconciliation"
                  ? "đối soát"
                  : ""}
              .
            </p>
          </div>
        )
      )}
      <div ref={sentinel} aria-hidden="true" />
      {hasMore && (
        <button
          className="button secondary inbox-more"
          disabled={loadingMore}
          onClick={() => void more()}
        >
          {loadingMore ? <LoaderCircle size={16} className="spin" /> : null}
          {loadingMore ? "Đang tải…" : "Xem thêm"}
        </button>
      )}
      {!hasMore && list.length > 20 && (
        <p className="inbox-end-label">Đã hiển thị hết thông báo</p>
      )}
      {!isChef && tab === "promotion" && (
        <Link className="text-button" href="/offers">
          Xem món giảm giá <ChevronRight size={15} />
        </Link>
      )}
    </div>
  );
}
