"use client";
import { MealToppings } from "./chef-toppings";
import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock,
  CookingPot,
  FileLock2,
  Landmark,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  Settings,
  ShoppingBag,
  Utensils,
  Wallet,
} from "lucide-react";
import { Link } from "./page-motion";
import { post, useApp } from "./providers";
import { useLoad, Button, Empty, Notice, NeedLogin, PageLoading } from "./app";
import { BrandLoading } from "./brand-loading";
import {
  BankSettings,
  FileUpload,
  KitchenSettings,
  MenuForm,
  ProductForm,
} from "./dashboard";
import {
  ChefMealPublication,
  ChefPreparationSummary,
} from "./preorder-settings";
import {
  ChefOrderCard,
  ChefOrderList,
  ChefRefundAlert,
  useChefWork,
  shortDate,
} from "./chef-orders";
import { SePaySettings } from "./sepay-settings";
import { PushSettings } from "./push-settings";
import { ChefSheet } from "./chef-sheet";
import { AnimatedValue } from "./animated-value";
import { money, parseUTC, MEAL_NAMES } from "@/lib/domain";
import {
  displayServiceDate,
  deliveryTime,
  shiftServiceDate,
} from "@/lib/preorder-domain";

function Meal({
  m,
  data,
  schedules,
  date,
  edit,
  reload,
  stock,
}: {
  m: any;
  data: any;
  schedules: any;
  date: string;
  edit: (m: any) => void;
  reload: () => void;
  stock: (m: any) => void;
}) {
  const { serverDate, serverNow } = useApp();
  const items = data.menu.filter((x: any) => x.meal_id === m.id);
  const [expanded, setExpanded] = useState(items.length > 0 && !m.disabled);
  useEffect(() => {
    if (items.length > 0 && !m.disabled) setExpanded(true);
    if (m.disabled) setExpanded(false);
  }, [items.length, m.disabled]);
  const upcoming =
    date !== serverDate ||
    (m.scheduled_open && parseUTC(m.scheduled_open).getTime() > serverNow());
  const state = m.disabled
    ? "Hết giờ"
    : m.schedule_state === "paused"
      ? "Tạm dừng"
      : m.schedule_state === "draft" ||
          (!m.schedule_state && !data.session?.manual_open)
        ? "Chưa đăng"
        : upcoming
          ? "Nhận đặt trước"
          : "Đang bán";
  return (
    <section className="chef-meal">
      <details
        open={expanded}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
      >
        <summary>
          <span>
            <strong>{m.name}</strong>
            <small>
              Nhận đến {m.cutoff_time?.slice(0, 5)}
              {m.day_offset ? " ngày kế tiếp" : ""}
            </small>
          </span>
          <span className="chef-meal-state">
            {items.length ? (
              <span
                className="status"
                data-status={
                  m.disabled
                    ? "EXPIRED"
                    : upcoming
                      ? "PREORDER"
                      : state === "Đang bán"
                        ? "COMPLETED"
                        : "PLACED"
                }
              >
                {state}
              </span>
            ) : (
              <span className="muted small">
                {m.disabled ? "Hết giờ" : "Chưa có món"}
              </span>
            )}
            <ChevronDown size={17} />
          </span>
        </summary>
        <div className="chef-meal-body">
          {items.length > 0 && !m.disabled && schedules?.date === date && (
            <ChefMealPublication
              date={date}
              meal={m}
              schedule={schedules.schedules.find(
                (s: any) => s.meal_id === m.id,
              )}
              preorderAllowed={schedules.settings.enabled}
              onSaved={reload}
            />
          )}
          {items.map((item: any) => (
            <div className="chef-menu-row" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <small>
                  {money(
                    data.campaign?.id === item.campaign_id
                      ? item.sale_price || item.price
                      : item.price,
                  )}
                  {!item.enabled ? " · Đang ẩn" : ""}
                </small>
                <MealToppings
                  item={item}
                  date={date}
                  meal={m}
                  reload={reload}
                />
              </div>
              <div className="chef-menu-controls">
                <button
                  type="button"
                  className={
                    item.stock ? "chef-stock-button" : "chef-stock-button empty"
                  }
                  disabled={m.disabled}
                  onClick={() => stock({ ...item, meal: m, date })}
                  aria-label={
                    "Cập nhật số suất " + item.name + " " + m.name.toLowerCase()
                  }
                >
                  {item.stock ? "Còn " + item.stock + " suất" : "Hết suất"}
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={m.disabled}
                  onClick={() => edit(item)}
                >
                  Điều chỉnh
                </button>
              </div>
            </div>
          ))}
          {!m.disabled && (
            <Button secondary onClick={() => edit({ meal_id: m.id })}>
              <Plus size={16} />
              Thêm món vào {m.name.toLowerCase()}
            </Button>
          )}
        </div>
      </details>
    </section>
  );
}
function StockSheet({
  item,
  onClose,
  onSaved,
}: {
  item: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(Number(item.stock)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    { toast } = useApp();
  return (
    <ChefSheet
      title="Số suất còn bán"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (lock.current) return;
          lock.current = true;
          setBusy(true);
          setError("");
          try {
            await post("chef/stock", {
              id: item.id,
              stock: value,
              expectedStock: Number(item.stock),
            });
            toast("Đã cập nhật số suất.");
            onSaved();
            onClose();
          } catch (e) {
            setError((e as Error).message);
            onSaved();
          } finally {
            lock.current = false;
            setBusy(false);
          }
        }}
      >
        <p>
          <strong>{item.name}</strong>
          <br />
          {item.meal.name} · {displayServiceDate(item.date)}
        </p>
        <label className="field">
          <span>Còn bán cho bữa này</span>
          <div className="chef-stock-editor">
            <button
              type="button"
              aria-label="Giảm một suất"
              disabled={busy || value === 0}
              onClick={() => setValue((n) => Math.max(0, n - 1))}
            >
              <Minus size={18} />
            </button>
            <input
              autoFocus
              type="number"
              min={0}
              max={1000}
              value={value}
              required
              onChange={(e) => setValue(Number(e.target.value))}
              disabled={busy}
            />
            <button
              type="button"
              aria-label="Tăng một suất"
              disabled={busy || value >= 1000}
              onClick={() => setValue((n) => Math.min(1000, n + 1))}
            >
              <Plus size={18} />
            </button>
          </div>
        </label>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => setValue(0)}
        >
          Đánh dấu hết suất
        </button>
        <p className="muted small">
          Chỉ đổi số còn bán của bữa này. Đơn đã đặt được giữ nguyên.
        </p>
        {error && <Notice error>{error}</Notice>}
        <Button disabled={busy} type="submit">
          {busy ? "Đang lưu…" : "Lưu số suất"}
        </Button>
      </form>
    </ChefSheet>
  );
}
export function ChefWorkspace() {
  const { user, revision, refresh, toast, serverDate, serverNow } = useApp(),
    params = useSearchParams(),
    router = useRouter();
  const tab = params.get("tab") || "overview",
    tomorrow = params.get("day") === "tomorrow";
  const date =
    tab === "menu" && tomorrow ? shiftServiceDate(serverDate, 1) : serverDate;
  const main = useLoad(user?.role === "chef" ? "chef?date=" + date : null, [
    revision,
    serverDate,
  ]);
  const schedules = useLoad(
    user?.role === "chef" && tab === "menu"
      ? "chef/schedules?date=" + date
      : null,
    [revision, serverDate],
  );
  const sepay = useLoad(
    user?.role === "chef" && tab === "settings" ? "chef/sepay" : null,
    [revision],
  );
  const work = useChefWork(
    user?.role === "chef" && (tab === "overview" || tab === "orders"),
  );
  const [productForm, setProductForm] = useState<any>(null),
    [menuForm, setMenuForm] = useState<any>(null),
    [stock, setStock] = useState<any>(null);
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const last = useRef<any>(null);
  if (main.data && user) last.current = { user: user.id, data: main.data };
  const data =
    main.data || (last.current?.user === user?.id ? last.current.data : null);
  const menuReady = data?.date === date;
  function reload() {
    main.reload();
    schedules.reload();
    refresh();
  }
  const next = data?.session?.next_open;
  useEffect(() => {
    if (tab !== "menu") return;
    const sync = () => {
      main.reload();
      schedules.reload();
    };
    window.addEventListener("tgbd:catalog-changed", sync);
    return () => window.removeEventListener("tgbd:catalog-changed", sync);
  }, [tab, main.reload, schedules.reload]);
  useEffect(() => {
    if (!next) return;
    const t = setTimeout(
      () => {
        main.reload();
        schedules.reload();
      },
      Math.min(
        2147483647,
        Math.max(300, parseUTC(next).getTime() - serverNow() + 150),
      ),
    );
    return () => clearTimeout(t);
  }, [next, main.reload, schedules.reload, serverNow]);
  function navigate(next: string) {
    router.push("/chef?tab=" + next, { scroll: false });
  }
  async function run(path: string, body: unknown, message = "Đã lưu.") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await post(path, body);
      reload();
      toast(message);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!user) return <NeedLogin />;
  if (user.role !== "chef")
    return (
      <Empty title="Bạn chưa có bếp đang hoạt động">
        <Link href="/chef/apply" className="button">
          Xem hồ sơ / đăng ký bếp
        </Link>
      </Empty>
    );
  if (!data)
    return main.error ? (
      <Notice error>{main.error}</Notice>
    ) : (
      <BrandLoading label="Đang tải bếp…" />
    );
  const c = data.chef,
    session = data.session;
  const held =
    work.data?.refunds && (tab === "overview" || tab === "orders")
      ? work.data.refunds.some((r: { held: number }) => r.held)
      : data.refundHold;
  const kitchenTitle = held
    ? "Tạm ngừng nhận đơn"
    : session?.is_open
      ? "Bếp đang mở"
      : session?.accepting_preorders
        ? "Đang nhận đặt trước"
        : session?.next_open
          ? "Mở lúc " + deliveryTime(session.next_open)
          : "Bếp đang đóng";
  const kitchen = (
    <div className="chef-kitchen-line">
      <span className="chef-kitchen-status">
        <i data-open={Boolean(!held && session?.is_open)} />
        {kitchenTitle}
      </span>
      <Button
        secondary
        disabled={busy || !menuReady || (held && !session?.is_open)}
        onClick={() => {
          if (
            session?.is_open &&
            !window.confirm(
              "Đóng bếp sẽ dừng nhận đơn mới của các bữa hôm nay. Đơn đã nhận và lịch ngày mai được giữ. Tiếp tục?",
            )
          )
            return;
          void run(
            "chef/kitchen",
            { isOpen: !session?.is_open },
            session?.is_open ? "Đã đóng bếp hôm nay." : "Đã mở bếp hôm nay.",
          );
        }}
      >
        {session?.is_open ? "Đóng bếp" : "Mở bếp hôm nay"}
      </Button>
    </div>
  );
  const title: Record<string, string> = {
    overview: c.name,
    orders: "Đơn hàng",
    menu: "Thực đơn",
    products: "Kho món",
    settings: "Cài đặt bếp",
  };
  return (
    <div className="chef-workspace">
      <header className="chef-page-header">
        <div>
          {["products", "settings"].includes(tab) && (
            <Link
              className="chef-back-link"
              href={"/chef?tab=" + (tab === "products" ? "menu" : "overview")}
            >
              <ChevronRight size={17} />
              Trở về
            </Link>
          )}
          <h1>{title[tab] || c.name}</h1>
          <p>
            {tab === "overview"
              ? "Hôm nay · " + displayServiceDate(serverDate)
              : c.name}
          </p>
        </div>
        {tab === "overview" ? (
          <Link
            className="icon-button"
            href="/chef?tab=settings"
            aria-label="Cài đặt bếp"
          >
            <Settings size={22} />
          </Link>
        ) : tab === "menu" ? (
          <Link className="chef-header-link" href="/chef?tab=products">
            <BookOpen size={18} />
            Kho món
          </Link>
        ) : tab === "orders" ? (
          <Link className="chef-header-link" href="/chef?tab=menu">
            <span className="status">{kitchenTitle}</span>
          </Link>
        ) : null}
      </header>
      {held && (
        <Notice error>
          Bếp tạm ngừng nhận đơn mới do quá hạn hoàn tiền. Đơn đã nhận vẫn cần
          xử lý. Bếp có thể nhận đơn mới khi Admin duyệt hết các khoản quá hạn.{" "}
          <Link className="text-button" href="/chef?tab=orders&filter=refunds">
            Xem yêu cầu
          </Link>
        </Notice>
      )}
      {main.error && (
        <Notice error>
          Chưa đồng bộ được dữ liệu mới.{" "}
          <button onClick={main.reload}>Thử lại</button>
        </Notice>
      )}
      {c.status !== "approved" && (
        <Notice error>
          Bếp chưa được phép nhận đơn. Kiểm tra hồ sơ hoặc liên hệ hỗ trợ.
        </Notice>
      )}
      {tab === "overview" && (
        <>
          <div className="chef-kitchen-line">
            <span className="chef-kitchen-status">
              <i data-open={Boolean(!held && session?.is_open)} />
              {kitchenTitle}
            </span>
            <Link className="text-button" href="/chef?tab=menu">
              Quản lý bữa <ChevronRight size={15} />
            </Link>
          </div>
          {(!c.account_no ||
            !data.products.length ||
            (!session?.is_open && !session?.accepting_preorders)) && (
            <details className="chef-setup">
              <summary>
                <CircleAlert size={17} />
                Thiết lập bếp <ChevronDown size={16} />
              </summary>
              <div>
                {!c.account_no && (
                  <Link href="/chef?tab=settings">
                    Thêm tài khoản nhận tiền <ChevronRight size={16} />
                  </Link>
                )}
                {!data.products.length && (
                  <Link href="/chef?tab=products">
                    Thêm món đầu tiên <ChevronRight size={16} />
                  </Link>
                )}
                <Link href="/chef?tab=menu">
                  Mở bếp hoặc đăng bữa <ChevronRight size={16} />
                </Link>
              </div>
            </details>
          )}
          {work.error && (
            <Notice error>
              Chưa đồng bộ số đơn.{" "}
              <button onClick={work.reload}>Thử lại</button>
            </Notice>
          )}
          <div className="chef-metrics">
            <Link href="/chef?tab=orders">
              <small>Cần làm</small>
              <b>
                {work.data ? (
                  <AnimatedValue>
                    {Number(work.data.counts.needs || 0)}
                  </AnimatedValue>
                ) : (
                  "…"
                )}{" "}
                <span>đơn</span>
              </b>
            </Link>
            <Link href="/chef?tab=orders&filter=preorder">
              <small>Đặt trước</small>
              <b>
                {work.data ? (
                  <AnimatedValue>
                    {Number(work.data.counts.preorder || 0)}
                  </AnimatedValue>
                ) : (
                  "…"
                )}{" "}
                <span>đơn</span>
              </b>
            </Link>
          </div>
          <div className="chef-section-title">
            <h2>Việc tiếp theo</h2>
            <Link href="/chef?tab=orders">
              Xem tất cả <ChevronRight size={15} />
            </Link>
          </div>
          {work.data?.orders[0] ? (
            <ChefOrderCard order={work.data.orders[0]} onChange={work.reload} />
          ) : !work.data ? (
            <PageLoading label="Đang tải đơn…" />
          ) : (
            <div className="chef-quiet-state">
              <CookingPot size={23} />
              <p>Chưa có việc cần làm</p>
              <Link href="/chef?tab=orders&filter=preorder">
                Xem lịch đặt trước
              </Link>
            </div>
          )}
          <ChefRefundAlert data={work.data} />
          {!!work.data?.shortages?.length && (
            <Link className="chef-alert neutral" href="/chef?tab=menu">
              <Utensils size={18} />
              <span>
                <b>{work.data.shortages[0].name} hết suất</b>
                <small>
                  {
                    MEAL_NAMES[
                      work.data.shortages[0].meal_id as keyof typeof MEAL_NAMES
                    ]
                  }
                </small>
              </span>
              <ChevronRight size={17} />
            </Link>
          )}
          <Link
            className="chef-revenue"
            href={"/chef?tab=orders&filter=completed&date=" + serverDate}
          >
            <span>
              <b>Đơn hoàn thành hôm nay</b>
              <small>{work.data?.revenue?.count ?? "…"} đơn</small>
            </span>
            <strong>
              {work.data ? (
                <AnimatedValue>{money(work.data.revenue.total)}</AnimatedValue>
              ) : (
                "…"
              )}
            </strong>
            <ChevronRight size={16} />
          </Link>
          {work.data?.counts?.prepaid_orders > 0 && (
            <p className="chef-prepaid-note">
              Đã thu trước <b>{money(work.data.counts.prepaid_amount)}</b> ·{" "}
              {work.data.counts.prepaid_orders} đơn chưa hoàn thành.
            </p>
          )}
          <details className="chef-lifetime">
            <summary>
              <Wallet size={17} />
              Báo cáo toàn kỳ <ChevronDown size={16} />
            </summary>
            <p>
              {data.stats.orders_count} đơn · Doanh số hoàn thành{" "}
              {money(data.stats.revenue)}
            </p>
          </details>
        </>
      )}
      {tab === "orders" && <ChefOrderList work={work} />}
      {tab === "products" && (
        <>
          <div className="chef-section-title">
            <h2>{data.products.length} món</h2>
            <Button onClick={() => setProductForm({})}>
              <Plus size={16} />
              Thêm món
            </Button>
          </div>
          {productForm && (
            <ChefSheet
              title={productForm.id ? "Chỉnh sửa món" : "Thêm món"}
              onClose={() => setProductForm(null)}
            >
              <ProductForm
                initial={productForm}
                onClose={() => setProductForm(null)}
                onSave={() => {
                  setProductForm(null);
                  reload();
                }}
              />
            </ChefSheet>
          )}
          {data.products.map((p: any) => (
            <article key={p.id} className="chef-product">
              <img
                src={p.image_url || "/icon.svg"}
                alt={p.name}
                loading="lazy"
              />
              <div>
                <h2>{p.name}</h2>
                <small>
                  {money(p.price)} · {p.active ? "Đang dùng" : "Đang ẩn"}
                </small>
              </div>
              <button
                type="button"
                onClick={() => setProductForm(p)}
                aria-label={"Chỉnh sửa " + p.name}
              >
                Sửa <ChevronRight size={15} />
              </button>
            </article>
          ))}
          {!data.products.length && (
            <Empty
              title="Kho món trống"
              body="Thêm món trước khi lên thực đơn theo bữa."
            />
          )}
        </>
      )}
      {tab === "menu" && (
        <>
          <nav className="chef-primary-tabs" aria-label="Ngày thực đơn">
            <Link
              href="/chef?tab=menu&day=today"
              scroll={false}
              aria-current={!tomorrow ? "page" : undefined}
            >
              Hôm nay · {shortDate(serverDate)}
            </Link>
            <Link
              href="/chef?tab=menu&day=tomorrow"
              scroll={false}
              aria-current={tomorrow ? "page" : undefined}
            >
              Ngày mai · {shortDate(shiftServiceDate(serverDate, 1))}
            </Link>
          </nav>
          {!tomorrow && kitchen}
          {tomorrow && (
            <div className="chef-copy-row">
              <span>Chưa đăng sẽ chưa nhận đơn</span>
              <Button
                secondary
                disabled={busy || !menuReady}
                onClick={() =>
                  void run(
                    "chef/menu-copy",
                    {},
                    "Đã sao chép. Kiểm tra và đăng từng bữa.",
                  )
                }
              >
                Chép từ hôm nay
              </Button>
            </div>
          )}
          {!c.account_no && (
            <Notice>
              Thêm tài khoản nhận tiền trong{" "}
              <Link href="/chef?tab=settings">Cài đặt bếp</Link> trước khi mở
              bán.
            </Notice>
          )}
          {data.campaign && (
            <Notice>
              Ưu đãi {data.campaign.name} đang mở. Có thể đặt giá giảm cho từng
              bữa.
            </Notice>
          )}
          <div className="chef-section-title">
            <h2>Thực đơn theo bữa</h2>
            <Button
              disabled={!menuReady || !data.products.some((p: any) => p.active)}
              onClick={() => setMenuForm({ _formDate: date, _formData: data })}
            >
              <Plus size={16} />
              Thêm món
            </Button>
          </div>
          {!data.products.some((p: any) => p.active) && (
            <Notice>
              Thêm món đang dùng vào{" "}
              <Link href="/chef?tab=products">Kho món</Link> trước.
            </Notice>
          )}
          {menuForm && (
            <ChefSheet
              title={"Món cho " + displayServiceDate(menuForm._formDate)}
              onClose={() => setMenuForm(null)}
            >
              <MenuForm
                key={menuForm._formDate}
                data={menuForm._formData}
                viewDate={date}
                initial={menuForm}
                onClose={() => setMenuForm(null)}
                onSave={() => {
                  setMenuForm(null);
                  reload();
                }}
              />
            </ChefSheet>
          )}
          {schedules.error && <Notice error>{schedules.error}</Notice>}
          {!menuReady ? (
            <PageLoading label="Đang đồng bộ thực đơn ngày mới…" />
          ) : (
            data.meals.map((m: any) => (
              <Meal
                key={date + m.id}
                m={m}
                data={data}
                schedules={schedules.data}
                date={date}
                edit={(item) =>
                  setMenuForm({ ...item, _formDate: date, _formData: data })
                }
                reload={reload}
                stock={setStock}
              />
            ))
          )}
          {stock && (
            <StockSheet
              item={stock}
              onClose={() => setStock(null)}
              onSaved={reload}
            />
          )}
          <Link
            className="chef-plan-link"
            href="/chef?tab=orders&filter=preorder"
          >
            <ShoppingBag size={17} />
            Đơn đặt trước và số suất theo khung <ChevronRight size={17} />
          </Link>
        </>
      )}
      {tab === "settings" && (
        <>
          <div className="chef-settings-list">
            <h2>Nhận tiền</h2>
            <details>
              <summary>
                <Landmark size={20} />
                <span>
                  <b>Tài khoản ngân hàng</b>
                  <small>
                    {c.account_no
                      ? c.bank_name +
                        " · •••• " +
                        String(c.account_no).slice(-4)
                      : "Chưa thiết lập"}
                  </small>
                </span>
                <ChevronDown size={17} />
              </summary>
              <BankSettings chef={c} onSave={reload} />
            </details>
            <details>
              <summary>
                <Check size={20} />
                <span>
                  <b>SePay</b>
                  <small>Tự nhận đơn khi đủ tiền</small>
                </span>
                <span className="status">
                  {sepay.data
                    ? sepay.data.enabled
                      ? "Đã bật"
                      : "Đang tắt"
                    : "…"}
                </span>
                <ChevronDown size={17} />
              </summary>
              <SePaySettings />
            </details>
            <h2>Vận hành</h2>
            <details>
              <summary>
                <MapPin size={20} />
                <span>
                  <b>Địa chỉ, vùng giao và phí</b>
                  <small>
                    {c.area} · {c.radius_km} km
                  </small>
                </span>
                <ChevronDown size={17} />
              </summary>
              <KitchenSettings key={c.id} chef={c} onSave={reload} />
            </details>
            <details>
              <summary>
                <Clock size={20} />
                <span>
                  <b>Thông báo thiết bị</b>
                  <small>Đơn mới, lịch nấu và hoàn tiền</small>
                </span>
                <ChevronDown size={17} />
              </summary>
              <PushSettings scope="chef" />
            </details>
            <Link className="chef-setting-link" href="/chef?tab=products">
              <BookOpen size={20} />
              <span>
                <b>Kho món</b>
                <small>
                  {data.products.length} món ·{" "}
                  {data.products.filter((p: any) => !p.active).length} đang ẩn
                </small>
              </span>
              <ChevronRight size={17} />
            </Link>
            <h2>Hồ sơ</h2>
            <details>
              <summary>
                <FileLock2 size={20} />
                <span>
                  <b>Giấy tờ riêng tư</b>
                  <small>{data.assets.length} tài liệu</small>
                </span>
                <ChevronDown size={17} />
              </summary>
              <div className="chef-document-list">
                <FileUpload kind="document" onUploaded={reload} />
                {data.assets.map((a: any) => (
                  <a
                    key={a.id}
                    href={"/api/files/" + a.id}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {a.original_name}
                  </a>
                ))}
              </div>
            </details>
          </div>
        </>
      )}
    </div>
  );
}
