"use client";
import type { Topping } from "@/lib/toppings";
import { lineKey, roomFor } from "@/lib/cart";
import { useServiceClock } from "./service-clock";
import type { DeliverySlot } from "@/lib/preorder-domain";
import { scheduleMode, deliverySlotAvailable } from "@/lib/preorder-domain";
import { parseUTC } from "@/lib/domain";
import { regularDish } from "@/lib/menu-availability";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { Actor, Dish, Location } from "@/lib/domain";
import { notificationInbox } from "@/lib/notification-domain";
import { useRouter } from "next/navigation";
import { RefreshTask } from "@/lib/refresh-task";
import { ClientLoadCache } from "@/lib/client-load-cache";
import { usePwaInstall } from "./pwa-install";
import { trackEvent } from "@/lib/analytics-client";
import { clearDevicePush, syncPushIdentity } from "@/lib/push-client";
import { readApiResponse } from "@/lib/api-response";
import {
  currentPosition,
  isUnresolvedLocation,
  reverseLocation,
} from "@/lib/location-client";
export async function request<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch("/api/" + path, {
    ...options,
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { "content-type": "application/json" }),
      ...options.headers,
    },
    cache: "no-store",
  });
  return readApiResponse<T>(response);
}
export const post = (path: string, body: unknown, method = "POST") =>
  request(path, { method, body: JSON.stringify(body) });
import { addLine, restoreCart, sameDelivery, type CartLine } from "@/lib/cart";
type ToastOptions = {
  key?: string;
  duration?: number;
  href?: string;
};
type Context = {
  serverDate: string;
  serverNow: () => number;
  pwaInstall: ReturnType<typeof usePwaInstall>;
  user: Actor | null;
  chef: {
    id: string;
    name: string;
    status: string;
    rejection_reason?: string;
  } | null;
  authReady: boolean;
  authError: string;
  storageReady: boolean;
  loadCache: ClientLoadCache;
  location: Location | null;
  cart: CartLine[];
  unread: number;
  inboxCounts: { customer: number; chef: number; admin: number };
  revision: number;
  toast: (message: string, options?: ToastOptions) => void;
  dismissToast: (key: string) => void;
  refresh: () => void;
  markNotificationRead: (id: string) => Promise<void>;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  setLocation: (value: Location) => void;
  add: (
    dish: Dish,
    quantity?: number,
    toppings?: Topping[],
    editing?: string,
  ) => boolean;
  setQuantity: (groupId: string, id: string, n: number) => void;
  setDeliverySlot: (groupId: string, slot: DeliverySlot) => void;
  confirmCartToday: (groupId: string) => void;
  clearCart: (groupId?: string) => void;
  locationOpen: boolean;
  setLocationOpen: (open: boolean) => void;
};
const AppContext = createContext<Context>(null!);
export const useApp = () => useContext(AppContext);
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const clock = useServiceClock();
  const pwaInstall = usePwaInstall();
  const [user, setUser] = useState<Actor | null>(null),
    [chef, setChef] = useState<Context["chef"]>(null),
    [authReady, setAuthReady] = useState(false),
    [authError, setAuthError] = useState(""),
    [location, setLocationState] = useState<Location | null>(null),
    [cart, setCart] = useState<CartLine[]>([]),
    [unread, setUnread] = useState(0),
    [inboxCounts, setInboxCounts] = useState({
      customer: 0,
      chef: 0,
      admin: 0,
    }),
    [revision, setRevision] = useState(0),
    [messages, setMessages] = useState<({ text: string } & ToastOptions)[]>([]),
    [locationOpen, setLocationOpen] = useState(false),
    [ready, setReady] = useState(false);
  const [loadCache] = useState(() => new ClientLoadCache());
  const authIdentity = useRef("");
  const authSequence = useRef(0);
  const notificationSequence = useRef(0);
  const refreshNotificationCounts = useRef<(() => void) | null>(null);
  const countsRevision = useRef(revision);
  const receivedNotifications = useRef(new Set<string>());
  const notificationReadQueue = useRef<Promise<void>>(Promise.resolve());
  const message = messages[0];
  const toast = useCallback((text: string, options: ToastOptions = {}) => {
    const next = { text, ...options };
    setMessages((current) => {
      if (!options.key) return [next, ...current.filter((item) => item.key)];
      const index = current.findIndex((item) => item.key === options.key);
      return index < 0
        ? [...current, next]
        : current.map((item, i) => (i === index ? next : item));
    });
  }, []);
  const dismissToast = useCallback((key: string) => {
    setMessages((current) => current.filter((item) => item.key !== key));
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(
      () =>
        setMessages((current) => current.filter((item) => item !== message)),
      message.duration || 4500,
    );
    return () => clearTimeout(timer);
  }, [message]);
  const refresh = useCallback(() => setRevision((x) => x + 1), []);
  const previousDay = useRef(clock.today);
  useEffect(() => {
    if (previousDay.current !== clock.today) {
      previousDay.current = clock.today;
      refresh();
    }
  }, [clock.today, refresh]);
  const markNotificationRead = useCallback(
    (id: string) => {
      const identity = authIdentity.current;
      const operation = notificationReadQueue.current
        .catch(() => {})
        .then(async () => {
          if (authIdentity.current !== identity) return;
          ++notificationSequence.current;
          const result = await post(
            `notifications/${encodeURIComponent(id)}/read`,
            {},
          );
          if (authIdentity.current !== identity) return;
          ++notificationSequence.current;
          setUnread(result.scopedCounts.customer.total);
          setInboxCounts({
            customer: result.scopedCounts.customer.total,
            chef: result.scopedCounts.chef.total,
            admin: result.scopedCounts.admin.total,
          });
          refresh();
        });
      notificationReadQueue.current = operation;
      return operation;
    },
    [refresh],
  );
  const authTask = useMemo(
    () =>
      new RefreshTask(async () => {
        const sequence = ++authSequence.current;
        const previousIdentity = authIdentity.current;
        try {
          const data = await request("auth/me");
          if (sequence !== authSequence.current) return;
          const identity = data.user
            ? `${data.user.id}:${data.user.role}`
            : "guest";
          if (authIdentity.current !== identity) {
            loadCache.clear();
            setUnread(0);
            setInboxCounts({ customer: 0, chef: 0, admin: 0 });
          }
          authIdentity.current = identity;
          setUser((previous) =>
            JSON.stringify(previous) === JSON.stringify(data.user)
              ? previous
              : data.user,
          );
          setChef((previous) =>
            JSON.stringify(previous) === JSON.stringify(data.chef)
              ? previous
              : data.chef,
          );
          setAuthError("");
          if (data.accountStatus === "deleted") {
            setCart([]);
            void clearDevicePush().catch(() => {});
            void post("auth/logout", {}).catch(() => {});
            toast(
              "Tài khoản đã bị xóa. Vui lòng liên hệ hỗ trợ nếu cần tra cứu đơn hàng.",
              { key: "account-deleted", duration: 8000 },
            );
            router.replace("/", { transitionTypes: ["page-back"] });
          } else if (
            !data.user &&
            previousIdentity &&
            previousIdentity !== "guest"
          ) {
            toast("Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.");
          }
        } catch (error) {
          if (sequence === authSequence.current)
            setAuthError((error as Error).message);
        } finally {
          if (sequence === authSequence.current) setAuthReady(true);
        }
      }),
    [loadCache, router, toast],
  );
  const refreshAuth = useCallback(() => authTask.run(true), [authTask]);
  const refreshAuthBackground = useCallback(() => authTask.run(), [authTask]);
  const clearAuth = useCallback(async () => {
    authSequence.current++;
    authIdentity.current = "guest";
    loadCache.clear();
    setUser(null);
    setChef(null);
    setUnread(0);
    setInboxCounts({ customer: 0, chef: 0, admin: 0 });
    setAuthError("");
    setAuthReady(true);
    await clearDevicePush().catch(() => {});
  }, [loadCache]);
  const logout = useCallback(async () => {
    await post("auth/logout", {});
    await clearAuth();
  }, [clearAuth]);
  const deleteAccount = useCallback(async () => {
    await post("profile", { confirmation: "DELETE" }, "DELETE");
    setCart([]);
    await clearAuth();
  }, [clearAuth]);
  useEffect(() => {
    if (authReady && !authError)
      void syncPushIdentity(user?.id || null).catch(() => {});
  }, [authReady, authError, user?.id]);
  useEffect(() => {
    void refreshAuth();
    try {
      const l = localStorage.getItem("tgbd-location"),
        c = localStorage.getItem("tgbd-cart");
      if (l) setLocationState(JSON.parse(l));
      if (c) setCart(restoreCart(JSON.parse(c)));
    } catch {
      localStorage.removeItem("tgbd-cart");
    }
    setReady(true);
  }, [refreshAuth]);
  useEffect(() => {
    if (ready) localStorage.setItem("tgbd-cart", JSON.stringify(cart));
  }, [cart, ready]);
  useEffect(() => {
    countsRevision.current = revision;
    if (!user?.id) {
      refreshNotificationCounts.current = null;
      setUnread(0);
      setInboxCounts({ customer: 0, chef: 0, admin: 0 });
      return;
    }
    const controller = new AbortController();
    const identity = authIdentity.current;
    const task = new RefreshTask(async () => {
      if (controller.signal.aborted || document.visibilityState === "hidden")
        return;
      const sequence = ++notificationSequence.current;
      try {
        const result = await request("notifications/counts", {
          signal: controller.signal,
        });
        if (
          controller.signal.aborted ||
          authIdentity.current !== identity ||
          sequence !== notificationSequence.current
        )
          return;
        setUnread(result.scopedCounts.customer.total);
        setInboxCounts({
          customer: result.scopedCounts.customer.total,
          chef: result.scopedCounts.chef.total,
          admin: result.scopedCounts.admin.total,
        });
      } catch {
        /* Keep the last known counts; focus/polling will refresh again. */
      }
    });
    const update = () => {
      void task.run();
    };
    refreshNotificationCounts.current = () => {
      void task.run(true);
    };
    update();
    const interval = setInterval(update, 30000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      refreshNotificationCounts.current = null;
      controller.abort();
      clearInterval(interval);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [user?.id, user?.role]);
  useEffect(() => {
    if (countsRevision.current === revision) return;
    countsRevision.current = revision;
    refreshNotificationCounts.current?.();
  }, [revision]);
  useEffect(() => {
    if (!user) return;
    let stopped = false,
      ws: WebSocket | null = null,
      retry: ReturnType<typeof setTimeout> | null = null,
      refreshTimer: ReturnType<typeof setTimeout> | null = null,
      attempt = 0;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (!stopped) refresh();
      }, 100);
    };
    const connect = async () => {
      const connectedAt = clock.now();
      try {
        const { ticket } = await request("realtime/ticket");
        if (stopped) return;
        const configured = process.env.NEXT_PUBLIC_WS_URL;
        const url = configured
          ? new URL(configured)
          : new URL("/realtime/socket", window.location.origin);
        if (url.pathname === "/") url.pathname = "/socket";
        if (url.protocol === "https:") url.protocol = "wss:";
        if (url.protocol === "http:") url.protocol = "ws:";
        url.searchParams.set("ticket", ticket);
        ws = new WebSocket(url);
        ws.onopen = () => {
          attempt = 0;
          scheduleRefresh();
          if (user.role === "admin") {
            window.__tgbdAdminSocketConnected = true;
            window.dispatchEvent(new CustomEvent("tgbd:admin-activity"));
            window.dispatchEvent(new CustomEvent("tgbd:admin-registrations"));
            window.dispatchEvent(
              new CustomEvent("tgbd:admin-chef-applications"),
            );
          }
        };
        ws.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data);
            if (data.type === "admin-activity" && user.role === "admin") {
              window.dispatchEvent(
                new CustomEvent("tgbd:admin-activity", {
                  detail: { kind: data.kind, changed: data.changed },
                }),
              );
              return;
            }
            if (data.type === "catalog-changed")
              window.dispatchEvent(new CustomEvent("tgbd:catalog-changed"));
            if (data.type === "account-access-changed") {
              toast(
                "Quyền hoặc trạng thái tài khoản đã được cập nhật. Vui lòng đăng nhập lại nếu được yêu cầu.",
              );
              void refreshAuth();
              scheduleRefresh();
            }
            if (data.type === "admin-analytics" && user.role === "admin")
              scheduleRefresh();
            if (
              data.type === "admin-user-registration" &&
              user.role === "admin"
            ) {
              if (window.location.pathname !== "/admin")
                toast("Có người dùng mới đăng ký.");
              window.dispatchEvent(
                new CustomEvent("tgbd:admin-registrations", {
                  detail: { alertId: data.alertId },
                }),
              );
              if (window.location.pathname !== "/admin") scheduleRefresh();
            }
            if (data.type === "admin-users-seen" && user.role === "admin")
              window.dispatchEvent(new CustomEvent("tgbd:admin-registrations"));
            if (data.type === "admin-chefs-seen" && user.role === "admin")
              window.dispatchEvent(
                new CustomEvent("tgbd:admin-chef-applications"),
              );
            if (data.type === "notification-read") scheduleRefresh();
            if (data.type === "refund-case-changed") scheduleRefresh();
            if (data.type === "notification") {
              if (receivedNotifications.current.has(data.id)) return;
              receivedNotifications.current.add(data.id);
              if (receivedNotifications.current.size > 500)
                receivedNotifications.current.delete(
                  receivedNotifications.current.values().next().value!,
                );
              if (
                user.role === "admin" &&
                window.location.pathname === "/admin" &&
                data.scope === "admin" &&
                data.href?.startsWith("/admin?tab=payments")
              ) {
                window.dispatchEvent(new CustomEvent("tgbd:admin-activity"));
                scheduleRefresh();
                return;
              }
              if (
                user.role === "admin" &&
                data.adminAlert?.type === "chef-application"
              ) {
                if (window.location.pathname !== "/admin")
                  toast("Có yêu cầu mở bếp mới.");
                window.dispatchEvent(
                  new CustomEvent("tgbd:admin-chef-applications", {
                    detail: { alertId: data.adminAlert.alertId },
                  }),
                );
                if (window.location.pathname === "/admin") return;
              } else {
                const chefArea =
                  window.location.pathname === "/chef" ||
                  window.location.pathname.startsWith("/chef/");
                const crossed = data.scope === "chef" && !chefArea;
                if (
                  (!data.created_at ||
                    parseUTC(data.created_at).getTime() >= connectedAt) &&
                  !(
                    chefArea &&
                    data.scope === "customer" &&
                    data.category !== "order"
                  ) &&
                  !(crossed && data.priority !== "high")
                )
                  toast(
                    (crossed
                      ? "Bếp của bạn · "
                      : chefArea && data.scope === "customer"
                        ? "Đơn mua của bạn · "
                        : "") + data.title,
                    {
                      key: "notification-" + data.id,
                      href:
                        data.scope === "admin" &&
                        user.role === "admin" &&
                        data.href?.startsWith("/admin?")
                          ? data.href + "&notice=" + encodeURIComponent(data.id)
                          : notificationInbox(data.scope) +
                            "?open=" +
                            encodeURIComponent(data.id),
                    },
                  );
              }
              scheduleRefresh();
            }
          } catch {}
        };
        ws.onclose = (event) => {
          if (user.role === "admin") {
            window.__tgbdAdminSocketConnected = false;
            window.dispatchEvent(new CustomEvent("tgbd:admin-activity"));
          }
          if (!stopped && event.code === 1008) {
            void refreshAuth();
            return;
          }
          if (!stopped)
            retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt++));
        };
        ws.onerror = () => ws?.close();
      } catch {
        if (!stopped) retry = setTimeout(connect, 10000);
      }
    };
    void connect();
    const focus = () => {
      refresh();
      void refreshAuthBackground();
    };
    window.addEventListener("focus", focus);
    return () => {
      stopped = true;
      window.__tgbdAdminSocketConnected = false;
      ws?.close();
      if (retry) clearTimeout(retry);
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("focus", focus);
    };
  }, [
    user?.id,
    user?.role,
    refresh,
    refreshAuth,
    refreshAuthBackground,
    toast,
  ]);
  useEffect(() => {
    if (!user?.id) return;
    const check = () => {
      if (document.visibilityState === "visible") void refreshAuthBackground();
    };
    // Detect revocation when WebSocket is unavailable or the app returns from background.
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [user?.id, refreshAuthBackground]);
  const setLocation = useCallback(
    (value: Location) => {
      setLocationState(value);
      localStorage.setItem("tgbd-location", JSON.stringify(value));
      refresh();
    },
    [refresh],
  );
  useEffect(() => {
    if (!ready || !authReady) return;
    const original = localStorage.getItem("tgbd-location");
    let existing: Location | null = null;
    try {
      existing = original ? JSON.parse(original) : null;
    } catch {}
    if (existing && !isUnresolvedLocation(existing.address)) return;
    let active = true;
    const stillCurrent = () =>
      active && localStorage.getItem("tgbd-location") === original;
    void (async () => {
      try {
        // A saved delivery address takes precedence over automatic GPS detection.
        if (user) {
          const data = await request("addresses");
          if (!stillCurrent()) return;
          const saved =
            data.addresses.find((a: { is_default: number }) => a.is_default) ||
            data.addresses[0];
          if (saved) {
            setLocation({
              addressId: saved.id,
              address: saved.address,
              lat: Number(saved.lat),
              lng: Number(saved.lng),
            });
            return;
          }
        }
        if (!existing && sessionStorage.getItem("tgbd-geo-asked")) return;
        sessionStorage.setItem("tgbd-geo-asked", "1");
        const coords = existing || (await currentPosition()).coords;
        const lat = "lat" in coords ? coords.lat : coords.latitude;
        const lng = "lng" in coords ? coords.lng : coords.longitude;
        let resolved: Location;
        try {
          resolved = await reverseLocation(lat, lng);
        } catch {
          resolved = {
            lat,
            lng,
            address: `Tọa độ: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          };
        }
        if (stillCurrent()) setLocation(resolved);
      } catch {
        /* The address picker remains available if GPS is denied. */
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, authReady, user, setLocation]);
  const add = (
    dish: Dish,
    quantity = 1,
    toppings: Topping[] = [],
    editing?: string,
  ) => {
    if (
      dish.mode === "WAITING" ||
      parseUTC(dish.cutoffAt).getTime() <= clock.now()
    ) {
      toast("Món chưa mở bán hoặc đã hết giờ nhận.");
      return false;
    }
    if (dish.mode === "PREORDER") {
      const now = new Date(clock.now());
      if (
        !dish.serviceDate ||
        !dish.opensAt ||
        scheduleMode(
          dish.serviceDate,
          dish.opensAt,
          dish.cutoffAt,
          true,
          now,
        ) !== "PREORDER"
      ) {
        toast("Lịch đặt trước đã thay đổi. Vui lòng chọn lại món.");
        return false;
      }
      const slot = dish.slots?.find((s) => s.id === dish.deliverySlotId);
      if (!slot || !deliverySlotAvailable(slot, now.getTime())) {
        toast("Chọn khung giờ giao còn nhận trước khi thêm món.");
        return false;
      }
    }
    if (dish.mode !== "PREORDER") {
      const current = regularDish(dish, new Date(clock.now()));
      if (!current) {
        toast("Món chưa mở bán, đã hết suất hoặc hết giờ nhận.");
        return false;
      }
      dish = current;
    }
    const newId = crypto.randomUUID();
    const updated = addLine(cart, dish, quantity, newId, toppings, editing);
    if (updated === cart) {
      toast("Không thể thêm. Kiểm tra số suất và giới hạn 30 phần mỗi món.");
      return false;
    }
    trackEvent("cart_add", location, {
      productId: dish.id,
      meal: dish.meal,
      role: user?.role,
    });
    setCart((old) =>
      old === cart
        ? updated
        : addLine(old, dish, quantity, newId, toppings, editing),
    );
    toast(
      editing
        ? updated.length < cart.length
          ? "Đã gộp các phần giống nhau"
          : "Đã cập nhật món"
        : cart.length && !cart.some((line) => sameDelivery(line.dish, dish))
          ? "Đã thêm vào nhóm giao riêng trong giỏ"
          : "Đã thêm vào giỏ",
    );
    return true;
  };
  const setQuantity = (groupId: string, id: string, n: number) =>
    setCart((old) =>
      old.flatMap((line) => {
        if (line.groupId !== groupId || lineKey(line) !== id) return [line];
        return n <= 0
          ? []
          : [
              {
                ...line,
                quantity: Math.min(n, Math.max(1, roomFor(old, line.dish, id))),
              },
            ];
      }),
    );
  return (
    <AppContext.Provider
      value={{
        serverDate: clock.today,
        serverNow: clock.now,
        pwaInstall,
        user,
        chef,
        authReady,
        authError,
        storageReady: ready,
        loadCache,
        location,
        cart,
        unread,
        inboxCounts,
        revision,
        toast,
        dismissToast,
        refresh,
        markNotificationRead,
        refreshAuth,
        logout,
        deleteAccount,
        setLocation,
        add,
        setQuantity,
        confirmCartToday: (groupId) =>
          setCart((old) =>
            old.map((line) =>
              line.groupId === groupId &&
              line.dish.mode === "PREORDER" &&
              line.dish.serviceDate === clock.today
                ? {
                    ...line,
                    dish: {
                      ...line.dish,
                      mode: "REGULAR",
                      slots: [],
                      deliverySlotId: undefined,
                      deliveryStartsAt: undefined,
                      deliveryEndsAt: undefined,
                      cancelBefore: undefined,
                    },
                  }
                : line,
            ),
          ),
        setDeliverySlot: (groupId, slot) =>
          setCart((old) =>
            old.map((line) =>
              line.groupId !== groupId
                ? line
                : {
                    ...line,
                    dish: {
                      ...line.dish,
                      deliverySlotId: slot.id,
                      deliveryStartsAt: slot.startsAt,
                      deliveryEndsAt: slot.endsAt,
                    },
                  },
            ),
          ),
        clearCart: (groupId) =>
          setCart((old) =>
            groupId ? old.filter((line) => line.groupId !== groupId) : [],
          ),
        locationOpen,
        setLocationOpen,
      }}
    >
      {children}
      {message && (
        <div className="toast" role="status">
          <span>{message.text}</span>
          {message.href && (
            <button
              onClick={() => {
                router.push(message.href!, {
                  transitionTypes: ["page-forward"],
                });
                setMessages((current) =>
                  current.filter((item) => item !== message),
                );
              }}
            >
              Xem
            </button>
          )}
        </div>
      )}
    </AppContext.Provider>
  );
}
