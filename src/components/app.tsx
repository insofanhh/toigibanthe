"use client";
import { CustomerRefunds } from "./customer-refunds";
import { useCartAvailability } from "./use-cart-availability";
import { VoucherChoice } from "./voucher-choice";
import { DeliveryFeeBreakdown } from "./delivery-fee-breakdown";
import type { DeliveryPricingQuote } from "@/lib/delivery-pricing";
import { UserSheet } from "./user-sheet";
import { CustomerCart } from "./customer-cart";
import { CustomerOrderDetail } from "./customer-order-detail";
import { CustomerNotifications } from "./customer-notifications";
import { ScopedNotifications } from "./scoped-notifications";
import { CustomerProfile } from "./customer-profile";
import { CustomerOrders } from "./customer-orders";
import { CustomerFavorites } from "./customer-favorites";
import { ToppingSheet, ToppingDetails } from "./topping-choice";
import { toppingKey, type PricedLine } from "@/lib/toppings";
import {
  cartGroups,
  roomFor,
  linePrice,
  lineKey,
  orderInput,
  quoteFor,
  type CartLine,
} from "@/lib/cart";
import {
  earliestAction,
  kitchenResponse,
  orderTiming,
} from "@/lib/order-timing";
import { AppSelect } from "./app-select";
import { deliverySlotAvailable } from "@/lib/preorder-domain";
import {
  catalogLabel,
  regularDish,
  menuOptionMode,
} from "@/lib/menu-availability";
import { MenuChoice, ScheduleSummary, dishHref } from "./menu-choice";
import { useCatalogClock } from "./catalog-clock";
import { deliveryTime, displayServiceDate } from "@/lib/preorder-domain";
import { serviceDate, parseUTC } from "@/lib/domain";
import { AnimatedValue } from "./animated-value";
import { AppIcon, BrandSymbol } from "./brand-symbol";
import { BrandLoading } from "./brand-loading";
import { PendingVerification } from "./email-verification";
import { ApiResponseError } from "@/lib/api-response";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type FormEvent,
} from "react";
import dynamic from "next/dynamic";
import { Link, PageMotion } from "./page-motion";
import Image from "next/image";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  House,
  ShoppingBag,
  Heart,
  Bell,
  UserRound,
  Search,
  MapPin,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Plus,
  Minus,
  Star,
  Clock,
  ChefHat,
  Sun,
  Sunrise,
  Moon,
  Sunset,
  X,
  Check,
  Settings,
  Ticket,
  HelpCircle,
  ShieldCheck,
  LogOut,
  LocateFixed,
  LoaderCircle,
  Copy,
  Download,
  CheckCircle2,
  Truck,
  Utensils,
  Wallet,
  ArrowUpRight,
  Mail,
  RefreshCw,
  Eye,
  EyeOff,
  Phone,
  CalendarDays,
  SlidersHorizontal,
} from "lucide-react";
import { useApp, request, post } from "./providers";
import { analyticsContext, trackEvent } from "@/lib/analytics-client";
import { safeLoginNext } from "@/lib/google-auth-domain";
import {
  pendingLoad,
  disabledLoad,
  type LoadSnapshot,
} from "@/lib/client-load-cache";
import { AddressPicker } from "./address-picker";
import { OrderReorder, HistoryReorder } from "./order-reorder";
import { OrderProgress } from "./order-progress";
import { ChefOrderDetail } from "./chef-order-detail";
import { ChefRefundAlert } from "./chef-orders";
import { DishReviews } from "./dish-reviews";
import { ChefReviews } from "./chef-reviews";
import { AccountSettings } from "./account-settings";
import { PasswordResetPage, PasswordResetRequest } from "./password-reset";
import { UserAvatar } from "./user-avatar";
import {
  CustomerPaymentRequestForm,
  PaymentRequestList,
} from "./payment-requests";
import {
  money,
  MEAL_NAMES,
  ORDER_LABELS,
  ORDER_NEXT,
  PAYMENT_REQUEST_STATUSES,
  type Dish,
  type Feed,
  type MealId,
} from "@/lib/domain";
const ChefDashboard = dynamic(
  () => import("./dashboard").then((m) => m.ChefDashboard),
  { loading: () => <BrandLoading label="Đang tải bếp…" /> },
);
const AdminDashboard = dynamic(
  () => import("./dashboard").then((m) => m.AdminDashboard),
  { loading: () => <BrandLoading label="Đang tải quản trị…" /> },
);
const ChefApplication = dynamic(() =>
  import("./dashboard").then((m) => m.ChefApplication),
);
const ChefMapPage = dynamic(
  () => import("./chef-map").then((m) => m.ChefMapPage),
  {
    ssr: false,
    loading: () => <div className="loading">Đang tải bản đồ bếp…</div>,
  },
);
const HomePopups = dynamic(
  () => import("./home-popups").then((m) => m.HomePopups),
  { ssr: false },
);
const DeliveryMap = dynamic(
  () => import("./delivery-map").then((m) => m.DeliveryMap),
  {
    ssr: false,
    loading: () => <div className="loading">Đang tải bản đồ…</div>,
  },
);
const fallbackLocation = {
  address: "Quận 3, TP. Hồ Chí Minh",
  lat: 10.7817,
  lng: 106.6809,
};
export function useLoad<T = any>(
  path: string | null,
  dependencies: unknown[] = [],
  requestVersion?: string,
) {
  const { loadCache, user, storageReady, authReady, location } = useApp();
  // Never fetch a fallback city before the saved delivery location is restored.
  const enabledPath =
    path?.startsWith("catalog") && (!storageReady || !authReady) ? null : path;
  // Refresh report data without replacing the visible cache entry with a loader.
  const requestPath =
    enabledPath && requestVersion !== undefined
      ? enabledPath +
        (enabledPath.includes("?") ? "&" : "?") +
        "v=" +
        encodeURIComponent(requestVersion)
      : enabledPath;
  const key = enabledPath
    ? `${user?.id || "guest"}:${user?.role || "guest"}:${enabledPath}`
    : null;
  const subscribe = useCallback(
    (listener: () => void) => loadCache.subscribe(key, listener),
    [loadCache, key],
  );
  const getSnapshot = useCallback(
    () => loadCache.read<T>(key),
    [loadCache, key],
  );
  const getServerSnapshot = useCallback(
    () => (key ? pendingLoad : disabledLoad) as LoadSnapshot<T>,
    [key],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const { data, error } = snapshot;
  useEffect(() => {
    if (
      !enabledPath?.startsWith("catalog?") ||
      !data ||
      !location ||
      !authReady
    )
      return;
    const q = new URLSearchParams(enabledPath.slice(8));
    if (q.has("product") || q.has("cursor")) return;
    const dishes = (data as unknown as Feed).dishes;
    if (!dishes) return;
    trackEvent("catalog", location, {
      resultCount: dishes.length,
      meal: (q.get("meal") || undefined) as MealId | undefined,
      dedupe: enabledPath,
      role: user?.role,
    });
    if (!q.get("meal")) {
      for (const meal of new Set(dishes.map((d) => d.meal)))
        trackEvent("catalog", location, {
          resultCount: dishes.filter((d) => d.meal === meal).length,
          meal,
          dedupe: enabledPath + ":" + meal,
          role: user?.role,
        });
    }
  }, [enabledPath, data, location, authReady, user?.role]);
  const missing = snapshot === pendingLoad;
  const stale = loadCache.isStale(key);
  const loading = !!path && (!enabledPath || snapshot.loading);
  const startRefresh = useCallback(
    (afterChange: boolean) => {
      if (key && requestPath)
        void loadCache.load(
          key,
          (signal) => request<T>(requestPath, { signal }),
          afterChange,
        );
    },
    [loadCache, key, requestPath],
  );
  const reload = useCallback(() => startRefresh(true), [startRefresh]);
  const revalidate = useCallback(() => startRefresh(false), [startRefresh]);
  const previous = useRef<{ key: string | null; dependencies: string } | null>(
    null,
  );
  const dependencyKey = JSON.stringify([dependencies, requestVersion]);
  useEffect(() => {
    const force =
      previous.current?.key === key &&
      previous.current.dependencies !== dependencyKey;
    const shouldLoad =
      missing ||
      stale ||
      !previous.current ||
      previous.current.key !== key ||
      force;
    previous.current = { key, dependencies: dependencyKey };
    if (key && requestPath && shouldLoad)
      void loadCache.load(
        key,
        (signal) => request<T>(requestPath, { signal }),
        force,
      );
  }, [loadCache, key, requestPath, dependencyKey, missing, stale]);
  useEffect(() => {
    if (!path?.startsWith("catalog")) return;
    const interval = setInterval(revalidate, 30000);
    window.addEventListener("focus", revalidate);
    window.addEventListener("tgbd:catalog-changed", reload);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("tgbd:catalog-changed", reload);
    };
  }, [path, reload, revalidate]);
  useEffect(() => {
    const catalog = data as Feed | null;
    if (!catalog?.meals || !catalog.meals.every((m) => m.cutoffAt)) return;
    const deadlines = [...catalog.meals, ...(catalog.dishes || [])]
      .map((item) => new Date(item.cutoffAt).getTime())
      .filter((time) => time > Date.now());
    const midnight = new Date();
    midnight.setTime(midnight.getTime() + 7 * 3600000);
    midnight.setUTCHours(24, 0, 0, 0);
    const next = Math.min(...deadlines, midnight.getTime() - 7 * 3600000);
    const timer = setTimeout(reload, Math.max(100, next - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [data, reload]);
  const setData = useCallback(
    (value: T | null) => {
      if (key) loadCache.set(key, value);
    },
    [loadCache, key],
  );
  return { data, error, loading, reload, revalidate, setData };
}
export function BackgroundRefreshNotice({
  loads,
}: {
  loads: { data: unknown; error: string; reload: () => void }[];
}) {
  const failed = loads.filter((load) => load.data && load.error);
  if (!failed.length) return null;
  return (
    <Notice error>
      Không thể cập nhật dữ liệu. Đang hiển thị dữ liệu đã tải.{" "}
      {failed[0].error}{" "}
      <button
        className="text-button"
        onClick={() => failed.forEach((load) => load.reload())}
      >
        Thử lại
      </button>
    </Notice>
  );
}
export function Button({
  children,
  onClick,
  type = "button",
  disabled = false,
  secondary = false,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  secondary?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      className={`${secondary ? "button secondary" : "button"} ${className}`}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Empty({
  icon: Icon = ShoppingBag,
  title,
  body,
  children,
}: {
  icon?: typeof ShoppingBag;
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={28} strokeWidth={1.3} />
      </div>
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {children}
    </div>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      className={`notice ${error ? "error" : ""}`}
      role={error ? "alert" : undefined}
    >
      {children}
    </div>
  );
}
export function PageTitle({
  title,
  subtitle,
  back = false,
  children,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  children?: ReactNode;
}) {
  const router = useRouter();
  return (
    <div className="page-title">
      <div>
        {back && (
          <button
            type="button"
            className="back"
            onClick={() => {
              if (window.history.length > 1) router.back();
              else router.replace("/", { transitionTypes: ["page-back"] });
            }}
          >
            <ArrowLeft size={17} /> Trở về
          </button>
        )}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
type NavMode = "user" | "chef";
function ModeSwitchIcon({
  size = 21,
  strokeWidth = 1.6,
}: {
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <span className="mode-switch-icon" aria-hidden="true">
      <RefreshCw size={size} strokeWidth={strokeWidth} />
      <UserRound size={Math.round(size * 0.46)} strokeWidth={strokeWidth} />
    </span>
  );
}
function Nav({ path }: { path: string }) {
  const { user, chef, inboxCounts } = useApp();
  const params = useSearchParams();
  const chefMode =
    (user?.role === "chef" || user?.role === "admin") &&
    chef?.status === "approved" &&
    (path === "/chef" || path.startsWith("/chef/"));
  const requestedMode: NavMode = chefMode ? "chef" : "user";
  const [mode, setMode] = useState<NavMode>(requestedMode);
  const [transition, setTransition] = useState<{
    from: NavMode;
    to: NavMode;
  } | null>(null);
  const navInitialized = useRef(false);
  const modeRef = useRef<NavMode>(requestedMode);
  useEffect(() => {
    let previous: NavMode | null = null;
    try {
      previous = window.sessionStorage.getItem(
        "tgbd-nav-mode",
      ) as NavMode | null;
    } catch {
      // Private browsing can disable session storage; the current nav still works.
    }
    const current = modeRef.current;
    const from = !navInitialized.current
      ? previous && previous !== requestedMode
        ? previous
        : null
      : current !== requestedMode
        ? current
        : null;
    navInitialized.current = true;
    modeRef.current = requestedMode;
    try {
      window.sessionStorage.setItem("tgbd-nav-mode", requestedMode);
    } catch {
      // Keep navigation usable when storage is unavailable.
    }
    if (!from) return;
    setTransition({ from, to: requestedMode });
    setMode(requestedMode);
    const timer = window.setTimeout(() => setTransition(null), 360);
    return () => window.clearTimeout(timer);
  }, [requestedMode]);

  const userItems = [
    ["/", "Home", House],
    ["/orders", "Đơn hàng", ShoppingBag],
    ["/favorites", "Thích", Heart],
    ["/notifications", "Thông báo", Bell],
    ["/me", "Tôi", UserRound],
  ] as const;
  const chefItems = [
    ["/chef?tab=overview", "Tổng quan", ChefHat],
    ["/chef?tab=orders", "Đơn hàng", ShoppingBag],
    ["/chef?tab=menu", "Thực đơn", Utensils],
    ["/chef/notifications", "Thông báo", Bell],
    ["/", "Chuyển đổi", ModeSwitchIcon],
  ] as const;
  const chefTab = params.get("tab") || "overview";
  function renderNav(navMode: NavMode, animation = "") {
    const items = navMode === "chef" ? chefItems : userItems;
    const unread = navMode === "chef" ? inboxCounts.chef : inboxCounts.customer;
    return (
      <nav
        className={`bottom-nav ${navMode === "chef" ? "chef-bottom-nav" : ""} ${animation}`}
        aria-label={navMode === "chef" ? "Điều hướng bếp" : "Điều hướng chính"}
        aria-hidden={animation.includes("exit") ? true : undefined}
      >
        {items.map(([href, label, Icon]) => {
          const baseHref = href.split("?")[0];
          const active =
            navMode === "chef"
              ? (baseHref === "/chef" &&
                  path === "/chef" &&
                  chefTab === href.split("tab=")[1]) ||
                (baseHref === "/chef/notifications" &&
                  path === "/chef/notifications")
              : href === "/"
                ? path === "/"
                : path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={active ? "active" : ""}
              aria-current={active ? "page" : undefined}
              tabIndex={animation.includes("exit") ? -1 : undefined}
            >
              <span className="nav-icon">
                <Icon size={21} strokeWidth={1.6} />
                {(href === "/notifications" ||
                  href === "/chef/notifications") &&
                  unread > 0 && (
                    <span className="badge">
                      <AnimatedValue>
                        {unread > 9 ? "9+" : unread}
                      </AnimatedValue>
                    </span>
                  )}
              </span>
              <span>
                {label}
                {navMode === "chef" &&
                  href === "/" &&
                  inboxCounts.customer > 0 && (
                    <i
                      className="inbox-cross-dot"
                      aria-label="Có thông báo cá nhân chưa đọc"
                    />
                  )}
              </span>
            </Link>
          );
        })}
      </nav>
    );
  }
  if (transition)
    return (
      <>
        {renderNav(transition.from, "nav-transition-exit")}
        {renderNav(transition.to, "nav-transition-enter")}
      </>
    );
  return renderNav(mode);
}
function Header() {
  const { location, storageReady, setLocationOpen } = useApp();
  return (
    <header className="header">
      <div className="header-inner">
        <Link href="/" className="brand">
          <BrandSymbol />
          <span>Tôi gì, bạn đó!</span>
        </Link>
        <button
          className="delivery-header"
          onClick={() => setLocationOpen(true)}
        >
          <MapPin size={18} />
          <span>
            <small>Giao đến</small>
            <strong>
              {!storageReady
                ? "Đang tải địa chỉ…"
                : location?.address || "Chọn địa chỉ giao"}
            </strong>
          </span>
          <ChevronDown size={15} />
        </button>
      </div>
    </header>
  );
}
function CartDock({ path }: { path: string }) {
  const { cart } = useApp();
  if (
    !cart.length ||
    ["/cart", "/checkout", "/login", "/reset-password"].includes(path) ||
    path.startsWith("/orders/") ||
    path.startsWith("/admin") ||
    path === "/chef" ||
    path.startsWith("/chef/")
  )
    return null;
  const groups = cartGroups(cart);
  const count = cart.reduce((a, x) => a + x.quantity, 0),
    total = cart.reduce((a, x) => a + x.quantity * linePrice(x), 0);
  return (
    <Link href="/cart" className="cart-dock">
      <span className="cart-count">
        <AnimatedValue>{count}</AnimatedValue>
      </span>
      <span>
        Xem giỏ hàng{" "}
        <small>
          {groups.size > 1 ? groups.size + " nhóm giao" : cart[0].dish.chefName}
        </small>
      </span>
      <strong>
        <AnimatedValue>{money(total)}</AnimatedValue>
      </strong>
      <ChevronRight size={17} />
    </Link>
  );
}
export function App({ pathname: path }: { pathname: string }) {
  const { user, authReady, authError, storageReady, refreshAuth } = useApp();
  const legacyOrder = useSearchParams().get("order");
  let content: ReactNode;
  if (path === "/") content = <Home />;
  else if (
    ["/nearby", "/recommended", "/offers", "/search"].includes(path) ||
    path.startsWith("/meal/")
  )
    content = <DishList path={path} />;
  else if (path.startsWith("/dishes/"))
    content = <DishDetail id={path.split("/")[2]} />;
  else if (path === "/chefs/map") content = <ChefMapPage />;
  else if (path === "/chefs" || path.startsWith("/chefs/"))
    content = <Chefs id={path.split("/")[2]} />;
  else if (path === "/orders") content = <CustomerOrders />;
  else if (path.startsWith("/orders/"))
    content = <OrderDetail id={path.split("/")[2]} />;
  else if (path === "/favorites") content = <CustomerFavorites />;
  else if (path === "/notifications") content = <CustomerNotifications />;
  else if (path === "/chef/notifications")
    content = <ScopedNotifications scope="chef" />;
  else if (path === "/me/refunds" || path.startsWith("/me/refunds/")) content = <CustomerRefunds id={path.split("/")[3]} />;
  else if (path === "/me") content = <CustomerProfile />;
  else if (path === "/me/addresses") content = <Addresses />;
  else if (path === "/me/vouchers") content = <Vouchers />;
  else if (path === "/me/settings") content = <ProfileSettings />;
  else if (path === "/cart") content = <CustomerCart />;
  else if (path === "/checkout") content = <Checkout />;
  else if (path === "/login") content = <Login />;
  else if (path === "/reset-password") content = <PasswordResetPage />;
  else if (path === "/chef/apply") content = <ChefApplication />;
  else if (path === "/chef")
    content =
      legacyOrder && /^[a-zA-Z0-9_-]{1,36}$/.test(legacyOrder) ? (
        <OrderDetail key={legacyOrder} id={legacyOrder} />
      ) : (
        <ChefDashboard />
      );
  else if (path === "/admin") content = <AdminDashboard />;
  else if (path === "/help" || path === "/privacy")
    content = <Information privacy={path === "/privacy"} />;
  else
    content = (
      <Empty title="Không tìm thấy trang">
        <Link href="/" className="button">
          Về trang chủ
        </Link>
      </Empty>
    );
  const privatePage =
    path === "/orders" ||
    path.startsWith("/orders/") ||
    path === "/favorites" ||
    path === "/notifications" ||
    path === "/me" ||
    path.startsWith("/me/") ||
    path === "/chef" ||
    path.startsWith("/chef/") ||
    path === "/admin" ||
    path === "/checkout";
  if ((privatePage || path === "/login") && !authReady)
    content = <BrandLoading label="Đang tải tài khoản…" />;
  else if ((privatePage || path === "/login") && authError && !user)
    content = (
      <Notice error>
        {authError} <button onClick={() => void refreshAuth()}>Thử lại</button>
      </Notice>
    );
  else if ((path === "/cart" || path === "/checkout") && !storageReady)
    content = <BrandLoading label="Đang tải giỏ hàng…" />;
  return (
    <>
      {path === "/" && <Header />}
      <main
        data-page={
          path === "/chef" || path === "/admin"
            ? undefined
            : path.startsWith("/orders/")
              ? "order-detail"
              : path.startsWith("/dishes/")
                ? "dish-detail"
                : path.slice(1) || "home"
        }
        className={`main ${path === "/admin" || path === "/chef" ? "dashboard-main" : ""} ${path === "/admin" ? "admin-main" : ""}`}
      >
        <PageMotion pageKey={path}>{content}</PageMotion>
      </main>
      <CartDock path={path} />
      {!["/checkout", "/cart", "/login", "/reset-password"].includes(path) && (
        <Nav path={path} />
      )}
      <LocationSheet />
      {path === "/" && <HomePopups />}
    </>
  );
}
export function feedPath(
  location: ReturnType<typeof useApp>["location"],
  extra = "",
) {
  const p = location || fallbackLocation;
  return `catalog?lat=${p.lat}&lng=${p.lng}${extra}`;
}
export function LoadingCards() {
  return (
    <div className="dish-grid">
      {Array.from({ length: 4 }, (_, i) => (
        <div className="skeleton-card" key={i}>
          <div className="skeleton image" />
          <div className="skeleton line" />
          <div className="skeleton line short" />
        </div>
      ))}
    </div>
  );
}
export function PageLoading({ label = "Đang tải…" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={20} />
      {label}
    </div>
  );
}
function SearchBox({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial),
    router = useRouter();
  return (
    <form
      className="search-box"
      onSubmit={(e) => {
        e.preventDefault();
        router.push("/search?q=" + encodeURIComponent(text), {
          transitionTypes: ["page-forward"],
        });
      }}
    >
      <Search size={20} strokeWidth={1.5} />
      <input
        aria-label="Tìm món ăn hoặc tên bếp"
        placeholder="Tìm món ăn hoặc tên bếp"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" aria-label="Tìm kiếm">
        <ArrowRight size={18} />
      </button>
    </form>
  );
}
function Meals({ meals }: { meals: Feed["meals"] }) {
  const icons = { breakfast: Sunrise, lunch: Sun, dinner: Sunset, late: Moon };
  return (
    <div className="meal-grid">
      {meals.map((m) => {
        const Icon = icons[m.id];
        return (
          <Link
            href={m.disabled ? "#" : "/meal/" + m.id}
            key={m.id}
            className={`meal ${m.disabled ? "disabled" : ""}`}
            aria-disabled={m.disabled}
            onClick={(e) => {
              if (m.disabled) e.preventDefault();
            }}
          >
            <span className={`meal-icon ${m.id}`}>
              <Icon size={27} strokeWidth={1.35} />
            </span>
            <span>
              {m.name}
              <small>
                {m.disabled
                  ? "Chưa có món nhận đặt"
                  : m.preorder
                    ? "Có món đặt trước"
                    : `Nhận đến ${m.cutoff}`}
              </small>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
function Section({
  title,
  subtitle,
  href,
  children,
}: {
  title: ReactNode;
  subtitle?: string;
  href?: string;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {href && (
          <Link href={href}>
            Xem thêm <ChevronRight size={15} />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
export function DishCard({
  dish,
  eager = false,
}: {
  dish: Dish;
  eager?: boolean;
}) {
  const { user, toast, add, refresh, serverNow } = useApp(),
    router = useRouter(),
    [liked, setLiked] = useState(dish.liked),
    [busy, setBusy] = useState(false);
  const liveOptions = dish.options?.flatMap((option) => {
    const mode = menuOptionMode(option, new Date(serverNow()));
    return mode === "REGULAR" || mode === "PREORDER"
      ? [{ ...option, mode }]
      : [];
  });
  const availability = catalogLabel(
    liveOptions || [],
    serviceDate(new Date(serverNow())),
  );
  const [custom, setCustom] = useState<Dish | null>(null);
  useEffect(() => setLiked(dish.liked), [dish.liked]);
  if (dish.options && !liveOptions?.length) return null;
  if (!dish.options && dish.mode === "WAITING") return null;
  async function like() {
    if (!user) {
      toast("Đăng nhập để lưu món yêu thích.");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await post("favorites", { productId: dish.id, liked: !liked });
      setLiked(!liked);
      refresh();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="dish-card">
      {custom && <ToppingSheet dish={custom} onClose={() => setCustom(null)} />}
      <div className="dish-photo">
        <Link href={dishHref(dish)}>
          <Image
            src={dish.image}
            alt={dish.name}
            fill
            sizes="(max-width: 600px) 50vw, 280px"
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
          />
        </Link>
        {dish.price < dish.originalPrice && (
          <span className="sale-label">
            −
            <AnimatedValue>
              {Math.round((1 - dish.price / dish.originalPrice) * 100)}
            </AnimatedValue>
            %
          </span>
        )}
        {availability.preorder && (
          <span className="dish-preorder-badge">
            {availability.regular
              ? "Có nhận đặt trước"
              : availability.preorderLabel}
          </span>
        )}
        <button
          className={`like-button ${liked ? "liked" : ""}`}
          onClick={like}
          disabled={busy}
          aria-label={liked ? "Bỏ thích " + dish.name : "Thích " + dish.name}
        >
          <Heart
            size={17}
            strokeWidth={1.5}
            fill={liked ? "currentColor" : "none"}
          />
        </button>
      </div>
      <div className="dish-body">
        <Link href={dishHref(dish)} className="dish-name">
          {dish.name}
        </Link>
        <Link className="chef-caption" href={"/chefs/" + dish.chefId}>
          {dish.chefName}
        </Link>
        <div className="dish-meta">
          <span>
            <Star size={12} fill="currentColor" />
            <AnimatedValue>
              {dish.rating ? dish.rating.toFixed(1) : "Mới"}
            </AnimatedValue>
            {dish.ratingCount > 0 && (
              <small>
                (<AnimatedValue>{dish.ratingCount}</AnimatedValue>)
              </small>
            )}
          </span>
          <span className="dot">·</span>
          <span>
            <AnimatedValue>{dish.distance.toFixed(1)}</AnimatedValue> km
          </span>
          <span className="dot">·</span>
          <span>
            {availability.preorder && !availability.regular ? (
              (() => {
                const starts = liveOptions
                  ?.filter((o) => o.mode === "PREORDER")
                  .flatMap((o) =>
                    o.slots
                      .filter((s) => deliverySlotAvailable(s, serverNow()))
                      .map((s) => s.startsAt),
                  )
                  .sort()[0];
                return starts
                  ? "Từ " + deliveryTime(starts)
                  : availability.dayLabel;
              })()
            ) : (
              <>
                Nấu <AnimatedValue>{dish.prepMinutes}</AnimatedValue> phút
              </>
            )}
          </span>
        </div>
        <div className="dish-bottom">
          <div>
            <strong>
              {!availability.regular &&
                dish.options?.some((o) => o.price !== dish.price) && (
                  <small>Từ </small>
                )}
              <AnimatedValue>{money(dish.price)}</AnimatedValue>
            </strong>
            {dish.price < dish.originalPrice && (
              <del>
                <AnimatedValue>{money(dish.originalPrice)}</AnimatedValue>
              </del>
            )}
          </div>
          <button
            className="add-button"
            onClick={() => {
              const current = regularDish(dish, new Date(serverNow()));
              if (current) {
                if (current.hasToppings) setCustom(current);
                else add(current);
              } else router.push(dishHref(dish));
            }}
            aria-label={availability.action + " " + dish.name}
          >
            {availability.regular ? (
              <Plus size={18} />
            ) : (
              <CalendarDays size={18} />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
function ChefCards({ chefs }: { chefs: Feed["chefs"] }) {
  return (
    <div className="chef-grid">
      {chefs.map((c) => (
        <Link className="chef-card" key={c.id} href={"/chefs/" + c.id}>
          <div className="chef-avatar">
            <Image
              src={c.avatar || "/icon.svg"}
              alt={c.name}
              fill
              sizes="64px"
            />
          </div>
          <h3>{c.name}</h3>
          <p>{c.area}</p>
          <div className="dish-meta">
            <span>
              <Star size={12} fill="currentColor" />
              <AnimatedValue>
                {c.rating ? c.rating.toFixed(1) : "Mới"}
              </AnimatedValue>
            </span>
            <span>·</span>
            <span>
              <AnimatedValue>{c.distance.toFixed(1)}</AnimatedValue> km
            </span>
          </div>
          <small>
            <AnimatedValue>{c.completedOrders}</AnimatedValue> đơn hoàn thành
          </small>
        </Link>
      ))}
    </div>
  );
}
function Home() {
  const { location, storageReady, revision, setLocationOpen } = useApp(),
    { data, error, loading, reload } = useLoad<Feed>(feedPath(location), [
      revision,
    ]),
    router = useRouter();
  useCatalogClock(data, reload);
  const recommended = data
    ? [...data.dishes]
        .filter(
          (d) => !data.dishes.slice(0, 10).some((first) => first.id === d.id),
        )
        .sort(
          (a, b) =>
            (b.rating * b.ratingCount) / (b.ratingCount + 10) -
            (a.rating * a.ratingCount) / (a.ratingCount + 10),
        )
        .slice(0, 10)
    : [];
  return (
    <>
      <div className="home-search">
        <SearchBox />
        <Link
          href="/chefs/map"
          className="filter-button"
          aria-label="Bếp gần bạn trên bản đồ"
          title="Bếp gần bạn trên bản đồ"
        >
          <svg
            width="25"
            height="25"
            viewBox="0 0 34 34"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 7c0 4-5 9-5 9S2 11 2 7a5 5 0 0 1 10 0Z" />
            <circle cx="7" cy="7" r="2" />
            <path d="M30 23c0 4-5 9-5 9s-5-5-5-9a5 5 0 0 1 10 0Z" />
            <circle cx="25" cy="23" r="2" />
            <path d="M14 7h12v10H5v10h12" />
            <circle cx="26" cy="7" r="2" fill="var(--mint)" />
            <circle cx="15" cy="17" r="2" fill="var(--mint)" />
            <circle cx="5" cy="17" r="2" fill="var(--mint)" />
            <circle cx="11" cy="27" r="2" fill="var(--mint)" />
          </svg>
        </Link>
      </div>
      {storageReady && !location && (
        <button className="area-note" onClick={() => setLocationOpen(true)}>
          <MapPin size={14} /> Đang xem khu vực Quận 3, TP.HCM{" "}
          <span>
            Đổi địa chỉ <ChevronRight size={13} />
          </span>
        </button>
      )}
      {error && (
        <Notice error>
          {error} <button onClick={reload}>Thử lại</button>
        </Notice>
      )}
      {!data
        ? !error && <LoadingCards />
        : data && (
            <>
              {data.banners[0] && (
                <Link href={data.banners[0].href} className="home-banner">
                  <div>
                    <span className="eyebrow">THỰC ĐƠN TRONG KHU VỰC</span>
                    <h1>{data.banners[0].title}</h1>
                    <p>{data.banners[0].body}</p>
                    <span className="banner-link">
                      Xem thực đơn <ArrowRight size={15} />
                    </span>
                  </div>
                  {data.banners[0].image_url ? (
                    <div className="banner-image">
                      <Image
                        src={data.banners[0].image_url}
                        alt=""
                        fill
                        sizes="250px"
                        loading="eager"
                      />
                    </div>
                  ) : (
                    <div className="banner-art">
                      <div className="bowl">
                        <Utensils size={38} strokeWidth={1.1} />
                      </div>
                      <span className="leaf one" />
                      <span className="leaf two" />
                    </div>
                  )}
                </Link>
              )}
              <Meals meals={data.meals} />
              <Section
                title="Gần bạn"

                href="/nearby"
              >
                {data.dishes.length ? (
                  <div className="dish-scroll">
                    {data.dishes.slice(0, 10).map((d, index) => (
                      <DishCard key={d.id} dish={d} eager={index < 2} />
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="Chưa có món đang nhận đặt"
                    body="Thử đổi địa chỉ hoặc quay lại vào bữa tiếp theo."
                  />
                )}
              </Section>
              {data.campaign &&
                data.dishes.some((d) => d.price < d.originalPrice) && (
                  <Section
                    title="Giảm giá"
                    subtitle={data.campaign.name}
                    href="/offers"
                  >
                    <div className="dish-scroll">
                      {data.dishes
                        .filter((d) => d.price < d.originalPrice)
                        .slice(0, 10)
                        .map((d, index) => (
                          <DishCard key={d.id} dish={d} eager={index < 2} />
                        ))}
                    </div>
                  </Section>
                )}
              {recommended.length > 0 && (
                <Section
                  title="Nên thử"

                  href="/recommended"
                >
                  <div className="dish-scroll">
                    {recommended.map((d, index) => (
                      <DishCard key={d.id} dish={d} eager={index < 2} />
                    ))}
                  </div>
                </Section>
              )}
              {data.chefs.length > 0 && (
                <Section
                  title="Gợi ý chef"

                  href="/chefs"
                >
                  <ChefCards
                    chefs={[...data.chefs]
                      .sort((a, b) => b.rating - a.rating)
                      .slice(0, 4)}
                  />
                </Section>
              )}
            </>
          )}
      <div className="home-footer">
        <ChefHat size={18} />
        <span>Tôi gì, bạn đó!</span>
        <Link href="/help">Trung tâm trợ giúp</Link>
      </div>
    </>
  );
}
const catalogPages = new Map<
  string,
  { signature: string; dishes: Dish[]; cursor: number | null }
>();
function DishList({ path }: { path: string }) {
  const params = useSearchParams(),
    { location, revision, user } = useApp(),
    [filtersOpen, setFiltersOpen] = useState(false),
    [all, setAll] = useState<Dish[]>([]),
    [source, setSource] = useState<Feed | null>(null),
    [cursor, setCursor] = useState<number | null>(null),
    [more, setMore] = useState(false),
    [moreError, setMoreError] = useState("");
  const pagination = useRef<AbortController | null>(null);
  const sort =
      params.get("sort") || (path === "/recommended" ? "rating" : "near"),
    maxPrice = params.get("maxPrice") || "",
    receiving = params.get("receiving") || "all";
  const meal = path.startsWith("/meal/") ? path.split("/")[2] : "",
    query = params.get("q") || "",
    extra = `&sort=${sort}&receiving=${receiving}${maxPrice ? "&maxPrice=" + maxPrice : ""}&limit=20${meal ? "&meal=" + meal : ""}${path === "/offers" ? "&sale=true" : ""}${query ? "&q=" + encodeURIComponent(query) : ""}`;
  const { data, error, loading, reload } = useLoad<Feed>(
    feedPath(location, extra),
    [revision],
  );
  const catalogKey = (user?.id || "guest") + ":" + feedPath(location, extra);
  useCatalogClock(data, reload);
  useEffect(() => {
    pagination.current?.abort();
    setMore(false);
    setMoreError("");
    return () => pagination.current?.abort();
  }, [location?.lat, location?.lng, extra]);
  useEffect(() => {
    if (data) {
      const signature = JSON.stringify(data.dishes),
        cached = catalogPages.get(catalogKey);
      const snapshot =
        cached?.signature === signature
          ? cached
          : { signature, dishes: data.dishes, cursor: data.cursor };
      catalogPages.set(catalogKey, snapshot);
      if (catalogPages.size > 20)
        catalogPages.delete(catalogPages.keys().next().value!);
      setAll(snapshot.dishes);
      setCursor(snapshot.cursor);
      setSource(data);
    }
  }, [data, catalogKey]);
  const loadMore = useCallback(async () => {
    if (cursor === null || more) return;
    const controller = new AbortController();
    pagination.current?.abort();
    pagination.current = controller;
    setMore(true);
    try {
      const d = await request<Feed>(
        feedPath(location, extra + "&cursor=" + cursor),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setAll((old) => {
        const dishes = [
          ...new Map([...old, ...d.dishes].map((d) => [d.id, d])).values(),
        ];
        const cached = catalogPages.get(catalogKey);
        if (cached)
          catalogPages.set(catalogKey, { ...cached, dishes, cursor: d.cursor });
        return dishes;
      });
      setCursor(d.cursor);
      setMoreError("");
    } catch (e) {
      if (!controller.signal.aborted) setMoreError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setMore(false);
    }
  }, [cursor, more, location, extra, catalogKey]);
  useEffect(() => {
    if (cursor === null || moreError) return;
    const node = document.getElementById("load-more");
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "100px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [cursor, loadMore, moreError]);
  const title = meal
    ? MEAL_NAMES[meal as MealId]
    : path === "/offers"
      ? "Giảm giá"
      : path === "/recommended"
        ? "Nên thử"
        : path === "/search"
          ? "Tìm món"
          : "Gần bạn";
  const list = source === data ? all : data?.dishes || [];
  return (
    <>
      <PageTitle
        title={title}
        subtitle={
          query
            ? `Kết quả cho “${query}”`
            : "Món đang nhận đặt tại địa chỉ đã chọn"
        }
        back
      />
      <SearchBox initial={query} />
      <div className="user-filter-row">
        <button
          className="button secondary"
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal size={17} />
          Lọc
          {(maxPrice || receiving !== "all" || sort !== "near") && (
            <span className="user-filter-dot" />
          )}
        </button>
        <span>
          {sort === "rating"
            ? "Đánh giá tốt"
            : sort === "price"
              ? "Giá thấp trước"
              : "Gần nhất"}
          {maxPrice ? " · Đến " + money(Number(maxPrice)) : ""}
          {receiving !== "all"
            ? " · " + (receiving === "regular" ? "Giao ngay" : "Đặt trước")
            : ""}
        </span>
        {(maxPrice || receiving !== "all") && (
          <Link href={path + (query ? "?q=" + encodeURIComponent(query) : "")}>
            Xóa lọc
          </Link>
        )}
      </div>
      {filtersOpen && (
        <UserSheet title="Lọc món" onClose={() => setFiltersOpen(false)}>
          <form
            className="form user-sheet-content"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget),
                url = new URL(window.location.href);
              for (const k of ["sort", "maxPrice", "receiving"]) {
                const v = String(form.get(k) || "");
                if (v) url.searchParams.set(k, v);
                else url.searchParams.delete(k);
              }
              window.history.replaceState(null, "", url.pathname + url.search);
              setFiltersOpen(false);
            }}
          >
            <Field label="Sắp xếp">
              <AppSelect name="sort" defaultValue={sort} aria-label="Sắp xếp">
                <option value="near">Gần nhất</option>
                <option value="rating">Đánh giá tốt</option>
                <option value="price">Giá thấp trước</option>
              </AppSelect>
            </Field>
            <Field label="Mức giá">
              <AppSelect
                name="maxPrice"
                defaultValue={maxPrice}
                aria-label="Mức giá"
              >
                <option value="">Tất cả mức giá</option>
                <option value="35000">Đến 35.000đ</option>
                <option value="50000">Đến 50.000đ</option>
                <option value="70000">Đến 70.000đ</option>
              </AppSelect>
            </Field>
            <Field label="Thời điểm nhận">
              <AppSelect name="receiving" defaultValue={receiving}>
                <option value="all">Tất cả</option>
                <option value="regular">Giao ngay</option>
                <option value="preorder">Đặt trước</option>
              </AppSelect>
            </Field>
            <Button type="submit">Áp dụng</Button>
          </form>
        </UserSheet>
      )}
      {error ? (
        <Notice error>{error}</Notice>
      ) : loading && !data ? (
        <LoadingCards />
      ) : list.length ? (
        <div className="dish-grid">
          {list.map((d, index) => (
            <DishCard key={d.id} dish={d} eager={index < 2} />
          ))}
        </div>
      ) : (
        <Empty
          title="Chưa tìm thấy món phù hợp"
          body="Thử đổi từ khóa, mức giá hoặc địa chỉ."
        >
          <Link href={path} className="button secondary">
            Xóa bộ lọc
          </Link>
        </Empty>
      )}
      <div id="load-more" className="list-end">
        {more ? (
          <LoaderCircle className="spin" size={20} />
        ) : cursor !== null ? (
          <Button secondary onClick={() => void loadMore()}>
            Tải thêm món
          </Button>
        ) : list.length > 0 ? (
          "Bạn đã xem hết món trong danh sách."
        ) : null}
        {moreError && <Notice error>{moreError}</Notice>}
      </div>
    </>
  );
}
function DishDetail({ id }: { id: string }) {
  const params = useSearchParams(),
    menuId = params.get("menu"),
    [custom, setCustom] = useState<Dish | null>(null),
    [choosing, setChoosing] = useState(false),
    { location, revision, add, user, serverNow } = useApp(),
    { data, error, loading, reload } = useLoad<Feed>(
      feedPath(location, "&product=" + encodeURIComponent(id)),
      [revision],
    );
  const reorder = params.get("reorder"),
    portion = params.get("portion");
  const prior = useLoad<import("@/lib/reorder").ReorderResult>(
    reorder && portion && location
      ? "orders/" +
          encodeURIComponent(reorder) +
          "/reorder?lat=" +
          location.lat +
          "&lng=" +
          location.lng
      : null,
    [revision],
  );
  const initial = prior.data?.options.find(
    (x) => x.itemId === portion && x.productId === id,
  )?.toppings;
  const d = data?.dishes.find(
    (d) =>
      d.id === id &&
      (!menuId ||
        d.menuId === menuId ||
        d.options?.some((o) => o.menuId === menuId)),
  );
  useCatalogClock(data, reload);
  useEffect(() => {
    if (d) {
      trackEvent("catalog", location, {
        resultCount: 1,
        meal: d.meal,
        dedupe: "dish-availability:" + d.menuId,
        role: user?.role,
      });
      trackEvent("dish_view", location, {
        productId: d.id,
        meal: d.meal,
        dedupe: d.menuId,
        role: user?.role,
      });
    }
  }, [d?.menuId, location, user?.role]);
  if (
    (loading && !data) ||
    (reorder && portion && prior.loading && !prior.data)
  )
    return <LoadingCards />;
  if (error) return <Notice error>{error}</Notice>;
  if (!d)
    return (
      <Empty
        title="Món đã ngừng bán hoặc chưa nhận đặt"
        body="Món có thể đã hết suất, hết giờ bữa hoặc ngoài bán kính giao."
      >
        <Link href="/" className="button">
          Chọn món khác
        </Link>
      </Empty>
    );
  const current = regularDish(d, new Date(serverNow()), menuId || undefined);
  const now = new Date(serverNow());
  const { preorder: hasPreorder, preorderLabel } = catalogLabel(
    (d.options || []).filter((o) => menuOptionMode(o, now) === "PREORDER"),
    serviceDate(now),
  );
  return (
    <>
      <PageTitle title={d.name} back />
      <div className="detail-grid">
        <div className="detail-photo">
          <Image
            src={d.image}
            alt={d.name}
            fill
            sizes="(max-width:700px) 100vw, 550px"
            loading="eager"
          />
        </div>
        <div className="detail-info">
          <Link className="chef-inline" href={"/chefs/" + d.chefId}>
            <ChefHat size={20} />
            {d.chefName}
            <ChevronRight size={17} />
          </Link>
          <div className="dish-meta">
            <DishReviews
              productId={d.id}
              name={d.name}
              rating={d.rating}
              count={d.ratingCount}
            />
            <span>
              <AnimatedValue>{d.distance.toFixed(1)}</AnimatedValue> km
            </span>
          </div>
          <div className="detail-price">
            {!current && d.options?.some((o) => o.price !== d.price) && (
              <small>Từ </small>
            )}
            <AnimatedValue>{money(current?.price ?? d.price)}</AnimatedValue>
            {(current?.price ?? d.price) < d.originalPrice && (
              <del>
                <AnimatedValue>{money(d.originalPrice)}</AnimatedValue>
              </del>
            )}
          </div>
          <p>{d.description}</p>
          <div className="info-pills">
            <span>
              <Clock size={15} /> <AnimatedValue>{d.prepMinutes}</AnimatedValue>{" "}
              phút chuẩn bị
            </span>
            <span>
              {current
                ? MEAL_NAMES[current.meal]
                : hasPreorder
                  ? preorderLabel
                  : "Chưa mở bán"}
            </span>
            <span>
              {!current && (d.options?.length || 0) > 1 ? (
                "Chọn bữa để xem số suất"
              ) : (
                <>
                  Còn <AnimatedValue>{current?.stock ?? d.stock}</AnimatedValue>{" "}
                  suất
                </>
              )}
            </span>
          </div>
          <h3>Thành phần & lưu ý</h3>
          <p>{d.ingredients || "Liên hệ bếp nếu bạn có dị ứng thực phẩm."}</p>

          {reorder &&
            portion &&
            (initial?.length ? (
              <p className="muted small">
                Lần trước
                <ToppingDetails items={initial} prices />
                Kiểm tra lại topping khi thêm món.
              </p>
            ) : prior.error ? (
              <Notice error>{prior.error}</Notice>
            ) : null)}
          <div className="dish-order-actions">
            {current && (
              <Button
                onClick={() => {
                  const available = regularDish(
                    d,
                    new Date(serverNow()),
                    menuId || undefined,
                  );
                  if (available) {
                    if (available.hasToppings || initial?.length)
                      setCustom(available);
                    else add(available);
                  }
                }}
              >
                <Plus size={18} /> Thêm vào giỏ · {money(current.price)}
              </Button>
            )}
            {hasPreorder && (
              <Button
                secondary={Boolean(current)}
                onClick={() => setChoosing(true)}
              >
                <CalendarDays size={18} /> {preorderLabel}
              </Button>
            )}
          </div>
          {custom && (
            <ToppingSheet
              dish={custom}
              initial={initial}
              onClose={() => setCustom(null)}
            />
          )}
          <MenuChoice
            initial={initial}
            dish={d}
            open={choosing}
            onClose={() => setChoosing(false)}
          />
          <p className="muted small">Phí giao sẽ hiển thị khi xác nhận đơn.</p>
        </div>
      </div>
    </>
  );
}
function Chefs({ id }: { id?: string }) {
  const { location } = useApp(),
    { data, error } = useLoad<Feed>(
      feedPath(
        location,
        "&limit=100" + (id ? "&chef=" + encodeURIComponent(id) : ""),
      ),
    ),
    { data: profile } = useLoad(id ? "chefs/" + id : null);
  const { data: mapFeed, error: mapError } = useLoad<{ chefs: Feed["chefs"] }>(
    !id
      ? "catalog/chefs-map?lat=" +
          (location?.lat ?? fallbackLocation.lat) +
          "&lng=" +
          (location?.lng ?? fallbackLocation.lng)
      : null,
  );
  if (!id)
    return (
      <>
        <PageTitle title="Các bếp gần bạn" back />
        {mapError ? (
          <Notice error>{mapError}</Notice>
        ) : mapFeed ? (
          <ChefCards chefs={mapFeed.chefs} />
        ) : (
          <LoadingCards />
        )}
      </>
    );
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <LoadingCards />;
  const c = profile?.chef;
  return (
    <>
      <PageTitle title="Thông tin bếp" back />
      {c && (
        <div className="chef-profile panel">
          <img src={c.avatar_url || "/icon.svg"} alt={c.name} />
          <div>
            <h2>{c.name}</h2>
            <span className="verified">
              <ShieldCheck size={14} /> Bếp đã được duyệt
            </span>
            <p>{c.bio}</p>
            <div className="dish-meta">
              <span>
                <Star size={14} />
                <AnimatedValue>{Number(c.rating).toFixed(1)}</AnimatedValue> (
                <AnimatedValue>{c.rating_count}</AnimatedValue>)
              </span>
              <span>{c.area}</span>
              <span>
                <AnimatedValue>{c.completed_orders}</AnimatedValue> đơn hoàn
                thành
              </span>
            </div>
          </div>
        </div>
      )}
      <Section title="Thực đơn đang nhận đặt">
        <div className="dish-grid">
          {data.dishes
            .filter((d) => d.chefId === id)
            .map((d, index) => (
              <DishCard key={d.id} dish={d} eager={index < 2} />
            ))}
        </div>
        {!data.dishes.some((d) => d.chefId === id) && (
          <Empty title="Bếp chưa có món phù hợp lúc này" />
        )}
      </Section>
      {c && <ChefReviews key={id} chefId={id} />}
    </>
  );
}
export function NeedLogin() {
  const params = useSearchParams();
  const pathname = usePathname();
  const next = pathname + (params.size ? "?" + params.toString() : "");
  return (
    <Empty
      icon={UserRound}
      title="Đăng nhập để tiếp tục"
      body="Lưu món yêu thích, đặt đơn và nhận thông báo của bạn."
    >
      <Link href={"/login?next=" + encodeURIComponent(next)} className="button">
        Đăng nhập
      </Link>
    </Empty>
  );
}
export function OrderCard({
  order: o,
  chef = false,
  reorder = false,
}: {
  order: any;
  chef?: boolean;
  reorder?: boolean;
}) {
  const { user, toast, refresh, serverDate, serverNow } = useApp();
  const [clock, setClock] = useState(serverNow());
  const receiptLock = useRef(false);
  const waiting = !chef ? kitchenResponse(o, serverNow()) : null;
  useEffect(() => {
    if (o.status !== "PLACED") return;
    const t = setInterval(() => setClock(serverNow()), 1000);
    return () => clearInterval(t);
  }, [o.status, serverNow]);
  const seconds = Math.max(
    0,
    Math.floor((parseUTC(o.expires_at).getTime() - clock) / 1000),
  );
  const [receiving, setReceiving] = useState(false);
  const canConfirmReceipt =
    !chef && user?.id === o.user_id && o.status === "DELIVERED";
  async function confirmReceipt() {
    if (receiptLock.current) return;
    receiptLock.current = true;
    setReceiving(true);
    try {
      await post("orders/" + o.id + "/action", { action: "COMPLETED" });
      refresh();
      toast("Đã nhận món. Cảm ơn bạn!");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      receiptLock.current = false;
      setReceiving(false);
    }
  }
  return (
    <article className="panel order-card-container">
      <Link className="order-card" href={"/orders/" + o.id}>
        <div className="order-card-icon">
          {o.dish_image ? (
            <img
              src={o.dish_image}
              alt={o.dish_names?.[0] || "Món đã đặt"}
              loading="lazy"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith("/icon.svg"))
                  e.currentTarget.src = "/icon.svg";
              }}
            />
          ) : (
            <ShoppingBag size={22} />
          )}
        </div>
        <div className="order-card-info">
          <strong>{chef ? o.recipient || o.chef_name : o.chef_name}</strong>
          {o.dish_names?.length > 0 && (
            <p className="order-dish-names">
              {o.portions?.some((p: any) => p.toppings?.length)
                ? o.portions
                    .map(
                      (p: any) =>
                        p.quantity +
                        " × " +
                        p.name +
                        (p.toppings?.length
                          ? " + " +
                            p.toppings.map((t: any) => t.name).join(", ")
                          : ""),
                    )
                    .join(" · ")
                : o.dish_names.join(" · ")}
            </p>
          )}
          {Number(o.item_quantity) > 0 && (
            <span className="order-item-count">
              <AnimatedValue>{o.dish_count}</AnimatedValue> món ·{" "}
              <AnimatedValue>{o.item_quantity}</AnimatedValue> phần
            </span>
          )}
          <p>
            #{o.code} · {parseUTC(o.created_at).toLocaleDateString("vi-VN")}
          </p>
        </div>
        <div className="order-card-total">
          <strong>
            <AnimatedValue>{money(o.total)}</AnimatedValue>
          </strong>
          <ChevronRight size={18} />
        </div>
      </Link>
      {o.service_date && (
        <div className="order-delivery-label">
          <span className="status preorder-tag">
            {o.service_date === serverDate &&
            !["COMPLETED", "CANCELLED", "REJECTED", "EXPIRED"].includes(
              o.status,
            )
              ? "Giao hôm nay"
              : (o.was_preorder ? "Đặt trước · " : "Giao · ") +
                displayServiceDate(o.service_date)}
          </span>
          <span>
            {deliveryTime(o.delivery_starts_at)}–
            {deliveryTime(o.delivery_ends_at)}
          </span>
        </div>
      )}
      <div className="order-card-footer">
        <div className="order-card-statuses">
          <span
            className="status"
            data-status={waiting?.overdue ? "PLACED" : o.status}
          >
            {waiting?.overdue
              ? "Bếp phản hồi chậm"
              : waiting && o.auto_accepted
                ? "Đã nhận tự động"
                : ORDER_LABELS[o.status]}
          </span>
          {o.payment_request_status && (
            <span
              className="status order-request-status"
              data-status={o.payment_request_status}
            >
              {o.payment_request_kind === "REFUND" ? "Hoàn tiền" : "Đối soát"} ·{" "}
              {PAYMENT_REQUEST_STATUSES[o.payment_request_status] ||
                o.payment_request_status}
            </span>
          )}
        </div>
        {waiting?.overdue && (
          <Link
            className="button secondary user-card-action"
            href={"/orders/" + o.id}
          >
            Xem xử lý
          </Link>
        )}
        {!chef && o.status === "PLACED" && seconds > 0 && (
          <Link className="button user-card-action" href={"/orders/" + o.id}>
            Thanh toán · {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")}
          </Link>
        )}
        {!chef && o.status === "DELIVERING" && (
          <Link
            className="button secondary user-card-action"
            href={"/orders/" + o.id + "?map=1"}
          >
            Xem tuyến
          </Link>
        )}
        {canConfirmReceipt && (
          <button
            type="button"
            className="status order-receive-button"
            data-status="COMPLETED"
            disabled={receiving}
            onClick={() => void confirmReceipt()}
          >
            {receiving ? (
              "Đang cập nhật…"
            ) : (
              <>
                <CheckCircle2 size={14} aria-hidden="true" />
                Đã nhận món
              </>
            )}
          </button>
        )}
        {reorder && !chef && <HistoryReorder orderId={o.id} />}
      </div>
    </article>
  );
}
export function NotificationList({ list }: { list: any[] }) {
  const { markNotificationRead, toast } = useApp();
  const router = useRouter();
  const opening = useRef(new Set<string>());
  async function open(n: any) {
    if (opening.current.has(n.id)) return;
    opening.current.add(n.id);
    try {
      await markNotificationRead(n.id);
      router.push(n.href, { transitionTypes: ["page-forward"] });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      opening.current.delete(n.id);
    }
  }
  return list.length ? (
    <div className="notification-list">
      {list.map((n) => (
        <Link
          className={"notification-item " + (!n.is_read ? "unread" : "")}
          key={n.id}
          href={n.href}
          onNavigate={(e) => {
            if (n.is_read) return;
            e.preventDefault();
            void open(n);
          }}
        >
          <span className="notification-dot" />
          <div>
            <strong>{n.title}</strong>
            <p>{n.body}</p>
            <small>
              {new Date(n.created_at.replace(" ", "T") + "Z").toLocaleString(
                "vi-VN",
              )}
            </small>
          </div>
          <ChevronRight size={17} />
        </Link>
      ))}
    </div>
  ) : (
    <div className="quiet-empty">Chưa có thông báo.</div>
  );
}
function ProfileSettings() {
  return <AccountSettings />;
}
function Login() {
  const { refreshAuth, user } = useApp(),
    router = useRouter(),
    params = useSearchParams(),
    [register, setRegister] = useState(false),
    [forgot, setForgot] = useState(false),
    [showPassword, setShowPassword] = useState(false),
    [busy, setBusy] = useState(false),
    [navigating, setNavigating] = useState(false),
    [verification, setVerification] = useState<{
      email: string;
      mailSent: boolean;
      mailFailed?: boolean;
    } | null>(null),
    [error, setError] = useState("");
  const { data: googleConfig } = useLoad<{ configured: boolean }>(
    "auth/google/config",
  );
  const googleError = params.get("google_error");
  const googleErrors: Record<string, string> = {
    not_configured:
      "Đăng nhập Google chưa được cấu hình. Bạn có thể đăng nhập bằng email.",
    cancelled:
      "Bạn đã hủy đăng nhập Google. Hãy chọn lại hoặc đăng nhập bằng email.",
    use_password:
      "Email này đã có tài khoản. Vui lòng đăng nhập bằng mật khẩu của tài khoản đó.",
    inactive: "Tài khoản đang bị tạm ngưng. Vui lòng liên hệ hỗ trợ.",
    deleted:
      "Tài khoản đã bị xóa. Vui lòng liên hệ hỗ trợ nếu cần tra cứu đơn hàng.",
    failed:
      "Không thể đăng nhập Google. Phiên có thể đã hết hạn, vui lòng thử lại.",
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await post("auth/" + (register ? "register" : "login"), {
        name: f.get("name"),
        email: f.get("email"),
        password: f.get("password"),
        next: safeLoginNext(params.get("next")),
      });
      if (result.verificationRequired) {
        setVerification({
          email: result.email,
          mailSent: result.mailSent,
          mailFailed: !result.mailSent,
        });
        return;
      }
      setNavigating(true);
      await refreshAuth();
      router.push(safeLoginNext(params.get("next")), {
        transitionTypes: ["page-forward"],
      });
    } catch (e) {
      setNavigating(false);
      if (
        e instanceof ApiResponseError &&
        e.code === "EMAIL_VERIFICATION_REQUIRED"
      ) {
        setVerification({
          email: String(f.get("email")).toLowerCase(),
          mailSent: false,
        });
        return;
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (verification)
    return (
      <PendingVerification
        email={verification.email}
        mailSent={verification.mailSent}
        mailFailed={verification.mailFailed}
        next={safeLoginNext(params.get("next"))}
        onBack={() => {
          setVerification(null);
          setRegister(false);
          setError("");
        }}
      />
    );
  if (user && !navigating)
    return (
      <>
        <PageTitle title="Bạn đã đăng nhập" />
        <Link href="/me" className="button">
          Vào tài khoản
        </Link>
      </>
    );
  if (forgot)
    return (
      <PasswordResetRequest
        onBack={() => {
          setForgot(false);
          setError("");
        }}
      />
    );
  return (
    <div className="auth-wrap">
      <div className="auth-icon">
        <AppIcon />
      </div>
      <h1>{register ? "Tạo tài khoản" : "Đăng nhập"}</h1>
      <p>Quản lý đơn hàng và các món đã lưu của bạn.</p>
      <button
        type="button"
        className="button secondary google-sign-in"
        disabled={!googleConfig?.configured || busy || navigating}
        onClick={() => {
          setNavigating(true);
          window.location.assign(
            "/api/auth/google?next=" +
              encodeURIComponent(safeLoginNext(params.get("next"))),
          );
        }}
      >
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M43.6 24.5c0-1.5-.1-2.8-.4-4.2H24v8h11c-.5 2.6-1.9 4.8-4 6.3v5.2h6.5c3.8-3.5 6.1-8.7 6.1-15.3Z"
          />
          <path
            fill="#34A853"
            d="M24 44c5.4 0 9.9-1.8 13.2-4.9l-6.5-5.2c-1.8 1.2-4.1 1.9-6.7 1.9-5.2 0-9.7-3.5-11.3-8.2H6v5.3C9.3 39.5 16.1 44 24 44Z"
          />
          <path
            fill="#FBBC05"
            d="M12.7 27.6a12 12 0 0 1 0-7.2v-5.3H6a20 20 0 0 0 0 17.8l6.7-5.3Z"
          />
          <path
            fill="#EA4335"
            d="M24 12.2c2.9 0 5.4 1 7.4 2.9l5.6-5.6A19 19 0 0 0 24 4C16.1 4 9.3 8.5 6 15.1l6.7 5.3c1.6-4.7 6.1-8.2 11.3-8.2Z"
          />
        </svg>
        Tiếp tục với Google
      </button>
      {googleConfig && !googleConfig.configured && (
        <p className="google-config-notice">
          Đăng nhập Google sẽ khả dụng sau khi hệ thống được cấu hình.
        </p>
      )}
      {googleError && (
        <Notice error>
          {googleErrors[googleError] || googleErrors.failed}
        </Notice>
      )}
      <div className="auth-divider">
        <span>hoặc dùng email</span>
      </div>
      <form className="form" onSubmit={submit}>
        {register && (
          <Field label="Tên của bạn">
            <input name="name" autoComplete="name" required minLength={2} />
          </Field>
        )}
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Mật khẩu">
          <div className="password-input">
            <input
              id="auth-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={register ? "new-password" : "current-password"}
              required
              minLength={register ? 10 : 1}
              maxLength={128}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              aria-pressed={showPassword}
              aria-controls="auth-password"
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? (
                <EyeOff size={19} strokeWidth={1.6} />
              ) : (
                <Eye size={19} strokeWidth={1.6} />
              )}
            </button>
          </div>
        </Field>
        {!register && (
          <button
            type="button"
            className="text-button auth-forgot-password"
            onClick={() => {
              setForgot(true);
              setError("");
            }}
          >
            Quên mật khẩu?
          </button>
        )}
        {error && <Notice error>{error}</Notice>}
        <Button type="submit" disabled={busy || navigating}>
          {busy ? (
            <LoaderCircle size={18} className="spin" />
          ) : register ? (
            "Tạo tài khoản"
          ) : (
            "Đăng nhập"
          )}
        </Button>
      </form>
      <button
        className="text-button"
        onClick={() => {
          setRegister(!register);
          setShowPassword(false);
          setError("");
        }}
      >
        {register ? "Đã có tài khoản? Đăng nhập" : "Chưa có tài khoản? Đăng ký"}
      </button>
    </div>
  );
}
export function PortionPicker({
  line,
  disabled = false,
}: {
  line: CartLine;
  disabled?: boolean;
}) {
  const { setQuantity, cart } = useApp();
  const { dish, quantity, groupId } = line;
  const limit = roomFor(cart, dish, lineKey(line));
  return (
    <div className="portion-picker">
      <div className="quantity">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setQuantity(groupId, lineKey(line), quantity - 1)}
          aria-label="Giảm số lượng"
        >
          <Minus size={14} />
        </button>
        <span>
          <AnimatedValue>{quantity}</AnimatedValue>
        </span>
        <button
          type="button"
          disabled={disabled || quantity >= limit}
          onClick={() => setQuantity(groupId, lineKey(line), quantity + 1)}
          aria-label="Tăng số lượng"
        >
          <Plus size={14} />
        </button>
      </div>
      {quantity >= limit && (
        <small>
          {limit === 30 ? "Tối đa 30 phần" : "Chỉ còn " + limit + " suất"}
        </small>
      )}
    </div>
  );
}
function Checkout() {
  const { cart } = useApp();
  const groups = cartGroups(cart);
  const id =
    useSearchParams().get("group") ??
    (groups.size === 1 ? cart[0].groupId : null);
  const lines = id ? groups.get(id) : undefined;
  if (!id || !lines)
    return (
      <Empty
        title={
          groups.size ? "Chọn nhóm giao để tiếp tục" : "Giỏ hàng chưa có món"
        }
      >
        <Link className="button" href={groups.size ? "/cart" : "/"}>
          {groups.size ? "Xem giỏ hàng" : "Xem món"}
        </Link>
      </Empty>
    );
  return <CheckoutGroup key={id} groupId={id} cart={lines} />;
}
function CheckoutGroup({
  groupId,
  cart,
}: {
  groupId: string;
  cart: CartLine[];
}) {
  const {
      cart: allLines,
      user,
      location,
      setLocationOpen,
      clearCart,
      setDeliverySlot,
      revision,
      serverDate,
      serverNow,
      confirmCartToday,
    } = useApp(),
    router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [key] = useState(() => crypto.randomUUID()),
    [pendingAttempt, setPendingAttempt] = useState<any>(null),
    [contactOpen, setContactOpen] = useState(false),
    [priceAccepted, setPriceAccepted] = useState<string | null>(null),
    [voucher, setVoucher] = useState(""),
    [quote, setQuote] = useState<{
      items: PricedLine[];
      subtotal: number;
      discount: number;
      deliveryFee: number;
      total: number;
      deliveryPricing?: DeliveryPricingQuote;
    } | null>(null),
    [quoteBusy, setQuoteBusy] = useState(false),
    [quoteError, setQuoteError] = useState(""),
    [quoteRevision, setQuoteRevision] = useState(0);
  const availability = useCartAvailability(cart, user?.id, revision);
  const deletedItems = cart.filter((l) =>
    availability.unavailableMenuIds.includes(l.dish.menuId),
  );
  const missingExtras = cart.filter((l) => availability.missing(l).length);
  const cartBlocked =
    missingExtras.length > 0 ||
    availability.checking ||
    !!availability.error ||
    deletedItems.length > 0;
  const locked = useRef(false);
  const attemptStorage = "tgbd-checkout:" + user?.id + ":" + groupId;
  const firstDish = cart[0]?.dish;
  const {
    data: book,
    loading: loadingBook,
    error: bookError,
    reload: reloadBook,
  } = useLoad<{
    addresses: {
      id: string;
      address: string;
      lat: number;
      lng: number;
      recipient: string;
      phone: string;
    }[];
  }>(user && location ? "addresses" : null, [revision]);
  const contact = book?.addresses?.find(
    (a) =>
      location &&
      (!location.addressId || a.id === location.addressId) &&
      a.address === location.address &&
      Number(a.lat) === location.lat &&
      Number(a.lng) === location.lng,
  );
  const addressKey = JSON.stringify([
    user?.id,
    location?.addressId,
    location?.address,
    location?.lat,
    location?.lng,
  ]);
  const [edits, setEdits] = useState<{
    key: string;
    recipient?: string;
    phone?: string;
  }>({ key: "" });
  const manual = edits.key === addressKey ? edits : { key: addressKey };
  const recipient = manual.recipient ?? contact?.recipient ?? user?.name ?? "";
  const phone = manual.phone ?? contact?.phone ?? user?.phone ?? "";
  const awaitingContact = Boolean(
    location?.addressId && !book && (loadingBook || bookError),
  );

  const { data: deliveryOptions, reload: reloadOptions } = useLoad<Feed>(
    firstDish?.scheduleId
      ? feedPath(location, "&product=" + firstDish.id)
      : null,
    [revision],
  );
  useCatalogClock(deliveryOptions, reloadOptions);
  const liveOption = deliveryOptions?.dishes
    .flatMap((d) => d.options || [])
    .find((o) => o.menuId === firstDish?.menuId);
  const availableSlots = deliveryOptions
    ? liveOption?.slots || []
    : firstDish?.slots || [];
  const otherSlots = new Set(
    allLines
      .filter(
        (line) =>
          line.groupId !== groupId && line.dish.chefId === firstDish?.chefId,
      )
      .map((line) => line.dish.deliverySlotId),
  );
  const liveSlot = availableSlots.find(
    (s) => s.id === firstDish?.deliverySlotId,
  );
  const invalidDelivery = Boolean(
    firstDish?.scheduleId &&
    deliveryOptions &&
    (!liveOption ||
      liveOption.mode === "WAITING" ||
      (liveOption.mode === "PREORDER" &&
        (!liveSlot || !deliverySlotAvailable(liveSlot, serverNow())))),
  );
  const mealOpened =
    firstDish?.mode === "PREORDER" &&
    firstDish.serviceDate === serverDate &&
    liveOption?.mode === "REGULAR";
  const deliverySelection = {
    deliverySlotId: firstDish?.deliverySlotId,
    serviceDate: firstDish?.serviceDate,
    expectedPreorder: firstDish?.mode === "PREORDER",
  };
  const selectionKey = JSON.stringify(deliverySelection);
  const itemsKey = JSON.stringify(cart.map(orderInput));
  const quoteResponseKey = useRef("");
  useEffect(() => {
    if (user && cart.length)
      trackEvent("checkout", location, {
        meal: cart[0].dish.meal,
        dedupe: "checkout:" + groupId,
        role: user.role,
      });
  }, [user?.id, location, cart.length]);
  useEffect(() => {
    let cancelled = false;
    setQuote(null);
    setQuoteError("");
    if (!user || !location || !cart.length || mealOpened || cartBlocked) {
      setQuoteBusy(false);
      return;
    }
    setQuoteBusy(true);
    const timer = setTimeout(() => {
      post("orders/quote", {
        items: JSON.parse(itemsKey),
        ...JSON.parse(selectionKey),
        lat: location.lat,
        lng: location.lng,
        voucher: voucher.trim().toUpperCase(),
      })
        .then((value) => {
          if (!cancelled) {
            quoteResponseKey.current = quoteInputKey;
            setQuote(value);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            const line = cart.find((l) => lineKey(l) === e.lineId);
            setQuoteError((line ? line.dish.name + " · " : "") + e.message);
          }
        })
        .finally(() => {
          if (!cancelled) setQuoteBusy(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    user?.id,
    location?.lat,
    location?.lng,
    itemsKey,
    selectionKey,
    mealOpened,
    voucher,
    quoteRevision,
    revision,
    availability.version,
    cartBlocked,
  ]);
  const finish = (id: string) => {
    try {
      sessionStorage.removeItem(attemptStorage);
    } catch {}
    clearCart(groupId);
    router.push("/orders/" + id, { transitionTypes: ["page-forward"] });
  };
  useEffect(() => {
    if (!user) return;
    let active = true;
    try {
      const saved = sessionStorage.getItem(attemptStorage);
      if (saved) {
        const a = JSON.parse(saved);
        setPendingAttempt(a);
        request("orders/attempt?key=" + encodeURIComponent(a.idempotencyKey))
          .then((r) => {
            if (active && r.id) finish(r.id);
          })
          .catch(() => {});
      }
    } catch {}
    return () => {
      active = false;
    };
  }, [attemptStorage]);
  const quoteInputKey = JSON.stringify([
    itemsKey,
    selectionKey,
    location?.lat,
    location?.lng,
    voucher,
  ]);
  const lastQuoted = useRef<{
    key: string;
    total: number;
    deliveryFee: number;
  } | null>(null);
  const [oldDeliveryFee, setOldDeliveryFee] = useState<number | null>(null);
  const [changedTotal, setChangedTotal] = useState(false);
  useEffect(() => {
    if (quote && quoteResponseKey.current === quoteInputKey) {
      if (
        lastQuoted.current?.key === quoteInputKey &&
        (lastQuoted.current.total !== quote.total ||
          lastQuoted.current.deliveryFee !== quote.deliveryFee)
      ) {
        setChangedTotal(true);
        setOldDeliveryFee(lastQuoted.current.deliveryFee);
      } else if (lastQuoted.current?.key !== quoteInputKey) {
        setChangedTotal(false);
        setPriceAccepted(null);
        setOldDeliveryFee(null);
      }
      lastQuoted.current = {
        key: quoteInputKey,
        total: quote.total,
        deliveryFee: quote.deliveryFee,
      };
    }
  }, [quote, quoteInputKey]);
  const priceNotice = Boolean(
    quote &&
    (changedTotal ||
      cart.some((l) => {
        const i = quoteFor(l, quote.items);
        return (
          !i ||
          linePrice(l) !== i.price ||
          toppingKey(l.toppings) !== toppingKey(i.toppings)
        );
      })),
  );
  const acceptedKey = quote
    ? JSON.stringify([
        quoteInputKey,
        quote.total,
        quote.deliveryFee,
        quote.items.map((i) => i.selection),
      ])
    : "";
  const pricesChanged = priceNotice && priceAccepted !== acceptedKey;
  const zeroTotal = quote?.total === 0;
  if (!user) return <NeedLogin />;
  if (!cart.length) return <Empty title="Giỏ hàng chưa có món" />;
  async function send(payload: any) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setPendingAttempt(payload);
    try {
      sessionStorage.setItem(attemptStorage, JSON.stringify(payload));
    } catch {}
    try {
      const found = await request(
        "orders/attempt?key=" + encodeURIComponent(payload.idempotencyKey),
      );
      if (found.id) {
        finish(found.id);
        return;
      }
      const result = await post("orders", payload);
      finish(result.id);
    } catch (e) {
      if (e instanceof ApiResponseError && e.code === "TOPPING_UNAVAILABLE")
        availability.retry();
      if (e instanceof ApiResponseError && e.status >= 400 && e.status < 500) {
        try {
          sessionStorage.removeItem(attemptStorage);
        } catch {}
        setPendingAttempt(null);
      }
      setError((e as Error).message);
      setQuoteRevision((n) => n + 1);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pendingAttempt) {
      void send(pendingAttempt);
      return;
    }
    if (
      locked.current ||
      busy ||
      awaitingContact ||
      cartBlocked ||
      invalidDelivery ||
      mealOpened ||
      pricesChanged ||
      !location ||
      !quote ||
      zeroTotal ||
      quoteResponseKey.current !== quoteInputKey ||
      quoteBusy
    )
      return;
    const f = new FormData(e.currentTarget);
    void send({
      ...deliverySelection,
      items: cart.map((x) => ({
        ...orderInput(x),
        expectedSelection: quoteFor(x, quote.items)?.selection,
      })),
      ...location,
      address: location.address,
      recipient: f.get("recipient"),
      phone: f.get("phone"),
      note: f.get("note"),
      voucher: voucher.trim().toUpperCase(),
      expectedTotal: quote.total,
      expectedDeliveryFee: quote.deliveryFee,
      idempotencyKey: key,
      analytics: analyticsContext(),
    });
  }
  return (
    <>
      <PageTitle
        title="Xác nhận đặt món"
        subtitle={cart[0].dish.chefName}
        back
      />
      {missingExtras.map((l) => (
        <Notice key={lineKey(l)} error>
          {l.dish.name} · Hết{" "}
          {availability
            .missing(l)
            .map((t) => t.name)
            .join(", ")}
          .{" "}
          <Link
            href={
              "/cart?group=" +
              encodeURIComponent(groupId) +
              "&edit=" +
              encodeURIComponent(lineKey(l))
            }
          >
            Sửa topping
          </Link>
        </Notice>
      ))}
      {deletedItems.length > 0 && (
        <Notice error>
          {deletedItems.map((l) => l.dish.name + " đã ngừng bán").join(", ")}.{" "}
          <Link href={"/cart?group=" + encodeURIComponent(groupId)}>
            Sửa giỏ hàng
          </Link>
        </Notice>
      )}
      {availability.error && (
        <Notice error>
          {availability.error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={availability.retry}
          >
            Thử lại
          </button>
        </Notice>
      )}
      {pendingAttempt && !busy && (
        <Notice>
          Đang kiểm tra đơn vừa tạo. Nếu đã chuyển tiền, đừng chuyển lại.
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void send(pendingAttempt)}
          >
            Kiểm tra đơn vừa tạo
          </button>
        </Notice>
      )}
      <form
        onSubmit={submit}
        className="checkout-grid user-checkout"
        aria-busy={busy}
      >
        <div className="panel form">
          <h2>Thông tin giao hàng</h2>
          {mealOpened && (
            <Notice>
              Bữa đã mở bán. Xác nhận để bỏ khung giờ đã chọn và giao theo thời
              gian chuẩn bị.
              {!invalidDelivery && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => confirmCartToday(groupId)}
                >
                  Xác nhận lịch giao hôm nay
                </button>
              )}
            </Notice>
          )}
          {firstDish?.serviceDate && (
            <>
              <ScheduleSummary dish={firstDish} hideSlot={!mealOpened} />
              {!mealOpened &&
                firstDish.cancelBefore &&
                firstDish.mode === "PREORDER" && (
                  <p className="muted small">
                    {parseUTC(firstDish.cancelBefore).getTime() > serverNow()
                      ? "Hủy trước " +
                        deliveryTime(firstDish.cancelBefore) +
                        " ngày " +
                        displayServiceDate(
                          serviceDate(parseUTC(firstDish.cancelBefore)),
                        ) +
                        "."
                      : "Đã qua hạn tự hủy sau thanh toán. Vui lòng kiểm tra kỹ khung giao."}
                  </p>
                )}
            </>
          )}
          {firstDish?.mode === "PREORDER" && !mealOpened && (
            <Field label={"Khung giờ giao · " + MEAL_NAMES[firstDish.meal]}>
              <AppSelect
                required
                value={firstDish.deliverySlotId || ""}
                onChange={(e) => {
                  const slot = availableSlots.find(
                    (s) => s.id === e.target.value,
                  );
                  if (slot) setDeliverySlot(groupId, slot);
                }}
              >
                <option value="" disabled>
                  Chọn khung giao
                </option>
                {availableSlots.map((slot) => (
                  <option
                    key={slot.id}
                    value={slot.id}
                    disabled={
                      otherSlots.has(slot.id) ||
                      !deliverySlotAvailable(slot, serverNow())
                    }
                  >
                    {deliveryTime(slot.startsAt)}–{deliveryTime(slot.endsAt)}
                    {!slot.automatic && !slot.remaining ? " · Đã đủ đơn" : ""}
                    {!slot.enabled ? " · Ngừng nhận" : ""}
                    {otherSlots.has(slot.id) ? " · Đã có nhóm giao" : ""}
                  </option>
                ))}
              </AppSelect>
            </Field>
          )}
          <button
            className="address-select"
            type="button"
            onClick={() => setLocationOpen(true)}
          >
            <MapPin size={18} />
            {location?.address || "Chọn địa chỉ giao"}
            <ChevronRight size={17} />
          </button>
          <button
            type="button"
            className="user-contact-summary"
            onClick={() => setContactOpen((v) => !v)}
          >
            <strong>
              {recipient || "Thêm người nhận"} · {phone || "Thêm số điện thoại"}
            </strong>
            <span>
              Sửa <ChevronDown size={16} />
            </span>
          </button>
          {!contactOpen && recipient && phone ? (
            <>
              <input type="hidden" name="recipient" value={recipient} />
              <input type="hidden" name="phone" value={phone} />
            </>
          ) : (
            <div className="form-row user-contact-fields is-open">
              <Field label="Người nhận">
                <input
                  name="recipient"
                  value={recipient}
                  onChange={(e) =>
                    setEdits({ ...manual, recipient: e.target.value })
                  }
                  required
                />
              </Field>
              <Field label="Số điện thoại">
                <input
                  name="phone"
                  value={phone}
                  onChange={(e) =>
                    setEdits({ ...manual, phone: e.target.value })
                  }
                  inputMode="tel"
                  required
                />
              </Field>
            </div>
          )}
          {bookError && location?.addressId && (
            <Notice error>
              Chưa tải được người nhận.{" "}
              <button
                type="button"
                className="text-button"
                onClick={reloadBook}
              >
                Thử lại
              </button>
            </Notice>
          )}
          <details className="user-disclosure">
            <summary>Ghi chú cho bếp</summary>
            <Field label="Ghi chú">
              <textarea
                name="note"
                placeholder="Khẩu vị hoặc lưu ý khi giao"
                rows={2}
              />
            </Field>
          </details>
          <VoucherChoice
            chefId={firstDish.chefId}
            subtotal={
              quote?.subtotal ??
              cart.reduce((s, l) => s + l.quantity * linePrice(l), 0)
            }
            value={voucher}
            onChange={setVoucher}
          />
          <Notice>
            Thanh toán bằng chuyển khoản tới tài khoản của bếp. Đơn cập nhật sau
            khi xác nhận tiền vào.
          </Notice>
        </div>
        <div className="panel summary">
          <h2>Đơn của bạn</h2>
          <Link
            href={"/cart?group=" + encodeURIComponent(groupId)}
            className="text-button"
          >
            Xem giỏ ·{" "}
            {allLines.length > cart.length
              ? "Còn nhóm khác chưa đặt"
              : "Sửa món"}
          </Link>
          {cart.map((x) => (
            <div key={lineKey(x)} className="checkout-line">
              <span>
                {x.dish.name}
                <ToppingDetails
                  items={quoteFor(x, quote?.items)?.toppings ?? x.toppings}
                  plain={cart.some(
                    (p) =>
                      p.dish.menuId === x.dish.menuId && p.toppings?.length,
                  )}
                  prices
                />
                {quote &&
                  (quoteFor(x, quote.items)?.price !== linePrice(x) ||
                    toppingKey(quoteFor(x, quote.items)?.toppings) !==
                      toppingKey(x.toppings)) && (
                    <small className="top-warning">
                      Đã thay đổi · Trước {money(linePrice(x))}/phần
                      <ToppingDetails items={x.toppings} prices />
                    </small>
                  )}
                {(x.dish.hasToppings || !!x.toppings?.length) && (
                  <Link
                    className="text-button top-action"
                    href={
                      "/cart?group=" +
                      encodeURIComponent(groupId) +
                      "&edit=" +
                      encodeURIComponent(lineKey(x))
                    }
                  >
                    Sửa
                  </Link>
                )}
              </span>
              <PortionPicker line={x} disabled={busy} />
              <strong>
                <AnimatedValue>
                  {money(
                    x.quantity *
                      (quoteFor(x, quote?.items)?.price ?? linePrice(x)),
                  )}
                </AnimatedValue>
              </strong>
            </div>
          ))}
          {quote && (
            <>
              <div>
                <span>
                  Tiền món
                  {cart.some((x) => x.toppings?.length) && (
                    <small className="top-details">Đã gồm topping</small>
                  )}
                </span>
                <strong>
                  <AnimatedValue>{money(quote.subtotal)}</AnimatedValue>
                </strong>
              </div>
              <div>
                <span>Phí giao</span>
                <strong>
                  <AnimatedValue>
                    {quote.deliveryFee === 0
                      ? "Miễn phí"
                      : money(quote.deliveryFee)}
                  </AnimatedValue>
                </strong>
              </div>
              <DeliveryFeeBreakdown value={quote.deliveryPricing} />
              {quote.discount > 0 && (
                <div>
                  <span>Voucher</span>
                  <strong>
                    −<AnimatedValue>{money(quote.discount)}</AnimatedValue>
                  </strong>
                </div>
              )}
              <div className="summary-total">
                <span>Tổng thanh toán</span>
                <strong>
                  <AnimatedValue>{money(quote.total)}</AnimatedValue>
                </strong>
              </div>
            </>
          )}
          {quoteBusy && <p role="status">Đang tính tổng tiền…</p>}
          {quoteError && (
            <Notice error>
              {quoteError}{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => setQuoteRevision((n) => n + 1)}
              >
                Thử lại
              </button>
            </Notice>
          )}
          {error && <Notice error>{error}</Notice>}
          {zeroTotal && (
            <Notice error>
              Đơn chưa có số tiền cần thanh toán. Vui lòng bỏ voucher và thử
              lại.
            </Notice>
          )}
          {invalidDelivery && (
            <Notice error>
              Lịch giao đã ngừng nhận hoặc khung đã đầy. Chọn khung khác hoặc
              chọn lại món.
            </Notice>
          )}
          {priceNotice && (
            <Notice>
              <label className="user-check">
                <input
                  type="checkbox"
                  checked={priceAccepted === acceptedKey}
                  onChange={(e) =>
                    setPriceAccepted(e.target.checked ? acceptedKey : null)
                  }
                />
                <span>
                  Giá đã thay đổi. Tôi đã kiểm tra tổng tiền{" "}
                  {quote && money(quote.total)}.
                  {oldDeliveryFee !== null &&
                    quote &&
                    oldDeliveryFee !== quote.deliveryFee && (
                      <span>
                        {" "}
                        Phí giao {money(oldDeliveryFee)} →{" "}
                        {money(quote.deliveryFee)}.
                      </span>
                    )}
                </span>
              </label>
            </Notice>
          )}
          <div className="user-bottom-action">
            <div>
              <small>
                {firstDish.mode === "PREORDER" ? "Đặt trước" : "Giao ngay"} ·{" "}
                {firstDish.serviceDate &&
                  displayServiceDate(firstDish.serviceDate)}
              </small>
              <strong>{quote ? money(quote.total) : "Đang tính tổng…"}</strong>
            </div>
            <Button
              type="submit"
              disabled={
                pricesChanged ||
                Boolean(pendingAttempt) ||
                busy ||
                awaitingContact ||
                !location ||
                !quote ||
                zeroTotal ||
                quoteResponseKey.current !== quoteInputKey ||
                quoteBusy ||
                cartBlocked ||
                invalidDelivery ||
                mealOpened
              }
            >
              {busy ? (
                <LoaderCircle size={17} className="spin" />
              ) : firstDish?.mode === "PREORDER" ? (
                "Tạo đơn · " + money(quote?.total || 0)
              ) : (
                "Tạo đơn · " + money(quote?.total || 0)
              )}
            </Button>
          </div>
          {!location && (
            <button
              type="button"
              className="text-button"
              onClick={() => setLocationOpen(true)}
            >
              Chọn địa chỉ để tiếp tục
            </button>
          )}
        </div>
      </form>
    </>
  );
}
function OrderDetail({ id }: { id: string }) {
  const { user, revision } = useApp();
  const route = useRouter(),
    pathname = usePathname();
  const { data, error, reload } = useLoad(user ? "orders/" + id : null, [
    revision,
  ]);
  const chefOrder =
    !!user &&
    data?.order &&
    data.order.user_id !== user.id &&
    (data.order.chef_user_id === user.id || user.role === "admin");
  useEffect(() => {
    if (!user || !data?.order || user.role === "admin") return;
    if (chefOrder && pathname.startsWith("/orders/"))
      route.replace("/chef?tab=orders&order=" + id, {
        transitionTypes: ["page-forward"],
      });
    else if (!chefOrder && pathname === "/chef")
      route.replace("/orders/" + id, { transitionTypes: ["page-back"] });
  }, [user, data?.order, chefOrder, pathname, route, id]);
  if (!user) return <NeedLogin />;
  if (!data?.order)
    return error ? (
      <Notice error>
        {error}
        <button onClick={reload}>Thử lại</button>
      </Notice>
    ) : (
      <PageLoading label="Đang tải đơn…" />
    );
  const chef = chefOrder;
  return (
    <>
      {error && (
        <Notice error>
          {error}
          <button onClick={reload}>Thử lại</button>
        </Notice>
      )}
      {chef ? (
        <ChefOrderDetail data={data} reload={reload} />
      ) : (
        <CustomerOrderDetail key={id} data={data} reload={reload} />
      )}
    </>
  );
}
function Vouchers() {
  const { data, error } = useLoad("vouchers"),
    { toast } = useApp();
  return (
    <>
      <PageTitle title="Voucher" back />
      {error && <Notice error>{error}</Notice>}
      {!data ? (
        error ? null : (
          <PageLoading label="Đang tải voucher…" />
        )
      ) : data.vouchers.length ? (
        data.vouchers.map((v: any) => (
          <div className="voucher-card panel" key={v.id}>
            <span className="voucher-icon">
              <Ticket size={28} strokeWidth={1.2} />
            </span>
            <div>
              <h3>{v.title}</h3>
              <p>
                Giảm {money(Number(v.discount_amount))} · {v.chef_name} · Đơn từ{" "}
                <AnimatedValue>{money(v.min_subtotal)}</AnimatedValue>
              </p>
              <small>
                Đến {new Date(v.expires_at).toLocaleDateString("vi-VN")}
              </small>
            </div>
            <button
              className="text-button"
              onClick={() => {
                navigator.clipboard.writeText(v.code);
                toast("Đã sao chép mã " + v.code);
              }}
            >
              {v.code}
              <Copy size={14} />
            </button>
          </div>
        ))
      ) : (
        <Empty icon={Ticket} title="Chưa có voucher phù hợp" />
      )}
    </>
  );
}
function Addresses() {
  const { user } = useApp();
  if (!user) return <NeedLogin />;
  return (
    <>
      <PageTitle title="Địa chỉ" back />
      <AddressPicker />
    </>
  );
}
function Information({ privacy }: { privacy: boolean }) {
  return (
    <>
      <PageTitle
        title={privacy ? "Chính sách & bảo mật" : "Trung tâm trợ giúp"}
        back
      />
      <div className="panel prose">
        {privacy ? (
          <>
            <h2>Dữ liệu tài khoản và đơn hàng</h2>
            <p>
              Thông tin giao hàng chỉ được cung cấp cho khách đặt, bếp phụ trách
              và quản trị viên để xử lý đơn.
            </p>
            <h2>Hồ sơ bếp</h2>
            <p>
              Tài liệu xác minh được lưu trong kho riêng tư. Chỉ chủ hồ sơ và
              quản trị viên được truy cập.
            </p>
            <h2>Thanh toán</h2>
            <p>
              Tiền chuyển trực tiếp tới tài khoản của bếp. Ứng dụng lưu thông
              tin đơn và xác nhận của bếp để hỗ trợ đối soát.
            </p>
            <Notice>
              Nội dung chính sách vận hành cần được chủ sản phẩm hoàn thiện
              trước khi mở bán công khai.
            </Notice>
          </>
        ) : (
          <>
            <details className="user-disclosure" open>
              <summary>Đặt món và thanh toán</summary>
              <div className="user-disclosure-content">
                <p>
                  Chọn địa chỉ, món và lịch giao. Mỗi nhóm giao được đặt, chuyển
                  khoản riêng. Tạo đơn rồi chuyển khoản đúng số tiền và nội dung
                  được hiển thị. Bếp đã bật SePay sẽ tự động nhận đơn khi SePay
                  xác nhận đủ tiền.
                </p>
              </div>
            </details>
            <details className="user-disclosure">
              <summary>Hủy đơn và hoàn tiền</summary>
              <div className="user-disclosure-content">
                <p>
                  Mở chi tiết đơn để xem quyền và hạn hủy. Hủy đơn đã có tiền sẽ
                  gửi yêu cầu cho bếp xử lý. Yêu cầu đối soát riêng chỉ gửi được
                  sau khi bếp đã báo giao, tối đa một lần. Bếp gửi bằng chứng để
                  hệ thống xem xét.
                </p>
              </div>
            </details>
            <details className="user-disclosure">
              <summary>Không thấy món gần bạn</summary>
              <div className="user-disclosure-content">
                <p>
                  Kiểm tra địa chỉ đã chọn. Món cần còn suất và nằm trong bán
                  kính giao. Món chưa đến bữa có thể đặt trước nếu bếp đã đăng
                  lịch và bật nhận đặt trước.
                </p>
              </div>
            </details>
            <details className="user-disclosure">
              <summary>Đặt trước hôm nay và ngày mai</summary>
              <div className="user-disclosure-content">
                <p>
                  Chọn ngày, bữa và khung một giờ còn nhận. Giờ giao đã chọn
                  được giữ trong giỏ và đơn. Khi bữa mở mà món còn ở giỏ, hệ
                  thống hỏi bạn trước khi chuyển sang giao theo thời gian chuẩn
                  bị.
                </p>
              </div>
            </details>
            <details className="user-disclosure">
              <summary>Đã chuyển tiền nhưng đơn chưa cập nhật</summary>
              <div className="user-disclosure-content">
                <p>
                  Mở đúng đơn và bấm Kiểm tra thanh toán. Nếu đã chuyển, đừng
                  chuyển lại. Với bếp xác nhận thủ công, bấm Tôi đã chuyển khoản
                  để bếp kiểm tra. Nếu đơn hết hạn, liên hệ bếp trong chi tiết
                  đơn và cung cấp mã đơn.
                </p>
              </div>
            </details>
            <Link href="/orders" className="button">
              Mở đơn của tôi
            </Link>
          </>
        )}
      </div>
    </>
  );
}
function LocationSheet() {
  const { locationOpen, setLocationOpen } = useApp();
  return locationOpen ? (
    <UserSheet title="Địa chỉ giao hàng" onClose={() => setLocationOpen(false)}>
      <div className="user-sheet-content">
        <AddressPicker onClose={() => setLocationOpen(false)} />
      </div>
    </UserSheet>
  ) : null;
}
