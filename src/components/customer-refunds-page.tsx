"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  FileText,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useApp } from "./providers";
import { useLoad, NeedLogin, Empty, Notice } from "./app";
import { Link } from "./page-motion";
import { BrandLoading } from "./brand-loading";
import { UserSheet } from "./user-sheet";
import { AnimatedValue } from "./animated-value";
import { CustomerReceiptControls } from "./customer-refund-actions";
import {
  refundOrigins,
  refundTabValid,
  useCustomerRefundList,
  type RefundPage,
} from "./customer-refund-list";
import {
  canConfirmRefund,
  customerRefundGroup,
  customerRefundState,
  type RefundEntry,
  type RefundTab,
} from "@/lib/customer-refund-ui";
import { money, parseUTC, PAYMENT_REQUEST_KINDS } from "@/lib/domain";

const tabs = [
  ["active", "Đang xử lý"],
  ["confirm", "Cần xác nhận"],
  ["history", "Lịch sử"],
] as const;
const date = (s: string, time = false) =>
  parseUTC(s).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
function Header({
  title,
  subtitle,
  onBack,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
}) {
  return (
    <div className="page-title">
      <div>
        <button type="button" className="back" onClick={onBack}>
          <ArrowLeft size={17} />
          Trở về
        </button>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </div>
  );
}
function Status({ value }: { value: RefundEntry }) {
  const state = customerRefundState(value),
    Icon = value.disputed
      ? ShieldCheck
      : value.receipt_response === "FULL"
        ? CircleCheck
        : Clock3;
  return (
    <span className="customer-refund-status" data-tone={state.tone}>
      <Icon size={13} />
      {state.label}
    </span>
  );
}
function Deadline({ value }: { value: RefundEntry }) {
  if (!value.due_at) return null;
  const full = value.receipt_response === "FULL",
    review = value.status === "REVIEW";
  const title = review
    ? "Hệ thống duyệt"
    : full
      ? "Bếp bổ sung chứng từ"
      : "Bếp xử lý";
  return (
    <p
      className="customer-refund-deadline"
      data-urgent={value.overdue ? "true" : undefined}
    >
      <Clock3 size={14} />
      <span>
        {title} · {value.overdue ? "Quá hạn từ" : "Hạn"}{" "}
        {date(value.due_at, true)}
      </span>
    </p>
  );
}
function ReceiptText({ value }: { value: RefundEntry }) {
  const state = customerRefundState(value);
  return (
    <>
      <p className="customer-refund-description">{state.description}</p>
      {state.received && (
        <p className="customer-refund-received">{state.received}</p>
      )}
    </>
  );
}
function Disclosure({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    id = useId();
  return (
    <div
      className="customer-refund-disclosure"
      data-open={open ? "true" : "false"}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        {title}
        <ChevronRight size={17} />
      </button>
      <div
        className="customer-refund-disclosure-content"
        id={id}
        aria-hidden={!open}
        inert={!open}
      >
        <div>{children}</div>
      </div>
    </div>
  );
}
function RefundTimeline({
  value,
  all = false,
}: {
  value: RefundEntry;
  all?: boolean;
}) {
  const events = [
    {
      id: "created",
      action: "CREATED",
      created_at: value.created_at,
      detail: null,
    },
    ...(value.events || []),
  ];
  return (
    <ol className="customer-refund-timeline">
      {(all ? events : events.slice(-4)).map((e) => {
        let detail: Record<string, unknown> = {};
        try {
          detail =
            typeof e.detail === "string"
              ? JSON.parse(e.detail)
              : ((e.detail || {}) as Record<string, unknown>);
        } catch {}
        const label =
          e.action === "RECEIPT"
            ? detail.response === "FULL"
              ? "Bạn xác nhận đã nhận đủ tiền"
              : detail.response === "PARTIAL"
                ? "Bạn báo nhận một phần"
                : "Bạn báo chưa nhận tiền"
            : (
                {
                  CREATED: "Đã tạo yêu cầu",
                  SUBMIT: "Bếp gửi chứng từ",
                  REVIEW: "Hệ thống kiểm tra hồ sơ",
                  DISPUTE: "Bạn yêu cầu kiểm tra lại",
                  DISPUTE_REVIEW: "Hệ thống cập nhật kết quả kiểm tra",
                } as Record<string, string>
              )[e.action] || "Cập nhật yêu cầu";
        return (
          <li key={e.id}>
            <span>{label}</span>
            <time dateTime={parseUTC(e.created_at).toISOString()}>
              {date(e.created_at, true)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
export function CustomerRefundPage({ id }: { id?: string }) {
  const { user } = useApp();
  if (!user) return <NeedLogin />;
  return id ? (
    <RefundDetail key={user.id + ":" + id} id={id} />
  ) : (
    <RefundList key={user.id} />
  );
}
function RefundList() {
  const { user, toast } = useApp(),
    params = useSearchParams(),
    router = useRouter();
  const requested = refundTabValid(params.get("tab"))
    ? (params.get("tab") as RefundTab)
    : undefined;
  const list = useCustomerRefundList(requested);
  const [selected, setSelected] = useState<{
    id: string;
    initial: RefundEntry;
    signal: number;
  } | null>(null);
  const nextSignal = useRef(0),
    previousGroup = useRef<RefundTab | null>(null);
  useEffect(() => {
    if (!requested && list.data?.enabled)
      router.replace("/me/refunds?tab=" + list.data.tab, { scroll: false });
  }, [requested, list.data?.tab, list.data?.enabled, router]);
  const selectedValue = selected
    ? list.entries.find((v) => v.id === selected.id) || selected.initial
    : null;
  useEffect(() => {
    if (!selectedValue || !previousGroup.current) return;
    const now = customerRefundGroup(selectedValue);
    if (now !== previousGroup.current) {
      toast(
        "Yêu cầu đã chuyển sang " +
          (now === "history"
            ? "Lịch sử"
            : now === "active"
              ? "Đang xử lý"
              : "Cần xác nhận") +
          ".",
        {
          key: "customer-refund-" + selectedValue.id,
          href: "/me/refunds/" + selectedValue.id,
        },
      );
      previousGroup.current = now;
    }
  }, [selectedValue, toast]);
  const counts = list.data?.counts;
  return (
    <div className="customer-refunds customer-refunds-v2">
      <Header
        title="Đối soát & hoàn tiền"
        onBack={() => router.push("/me", { transitionTypes: ["page-back"] })}
      />
      {list.data?.enabled === false ? (
        <Empty
          title="Chức năng đang tạm dừng"
          body="Vui lòng liên hệ Trung tâm trợ giúp nếu cần hỗ trợ."
        >
          <Link className="button" href="/help">
            Trung tâm trợ giúp
          </Link>
        </Empty>
      ) : (
        <>
          <nav
            className="user-tabs customer-refund-tabs"
            aria-label="Nhóm đối soát"
          >
            {tabs.map(([key, label]) => (
              <Link
                key={key}
                href={"/me/refunds?tab=" + key}
                scroll={false}
                className={list.tab === key ? "selected" : ""}
                aria-current={list.tab === key ? "page" : undefined}
                aria-label={
                  label + (counts ? ", " + counts[key] + " yêu cầu" : "")
                }
                onNavigate={() => {
                  setSelected(null);
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
              >
                <span>{label}</span>
                {counts && (
                  <b aria-hidden="true">
                    <AnimatedValue>
                      {counts[key] > 99 ? "99+" : counts[key]}
                    </AnimatedValue>
                  </b>
                )}
              </Link>
            ))}
          </nav>
          <p className="customer-refund-intro">
            {list.tab === "confirm"
              ? "Xác nhận khoản tiền bạn đã nhận từ bếp."
              : list.tab === "history"
                ? "Các yêu cầu đã được hệ thống duyệt xử lý."
                : "Theo dõi yêu cầu và cập nhật từ bếp, hệ thống."}
          </p>
          {list.error && (
            <Notice error>
              {list.error}{" "}
              <button className="text-button" onClick={list.retry}>
                Thử lại
              </button>
            </Notice>
          )}
          {!list.initialized && list.error ? null : !list.initialized ? (
            <BrandLoading label="Đang tải yêu cầu…" />
          ) : !list.items.length ? (
            <Empty
              title="Chưa có yêu cầu trong mục này"
              body={
                list.tab === "confirm"
                  ? "Yêu cầu cần xác nhận tiền hoàn sẽ xuất hiện tại đây."
                  : list.tab === "history"
                    ? "Yêu cầu đã xử lý sẽ được lưu tại đây."
                    : "Yêu cầu sau khi hủy đơn hoặc gửi đối soát sẽ xuất hiện tại đây."
              }
            />
          ) : (
            <div className="customer-refund-list" key={list.tab}>
              {list.items.map((v) => (
                <article
                  className="customer-refund-card"
                  key={v.id}
                  data-request={v.id}
                >
                  <Link
                    className="customer-refund-card-main"
                    href={"/me/refunds/" + v.id}
                    onNavigate={() => list.remember(v.id)}
                    aria-label={"Chi tiết yêu cầu đơn " + v.code}
                  >
                    <div className="customer-refund-card-heading">
                      <h2 title={v.chef_name}>{v.chef_name}</h2>
                      <strong
                        aria-label={
                          "Số tiền yêu cầu " + money(Number(v.amount))
                        }
                      >
                        <AnimatedValue>{money(Number(v.amount))}</AnimatedValue>
                      </strong>
                    </div>
                    <p className="customer-refund-meta">
                      Đơn #{v.code} · {date(v.created_at)}
                    </p>
                    <Status value={v} />
                    <ReceiptText value={v} />
                    {!!v.overdue && (
                      <p className="customer-refund-warning">
                        <TriangleAlert size={14} />
                        {v.receipt_response === "FULL"
                          ? "Đã quá hạn bổ sung chứng từ hoặc duyệt hồ sơ."
                          : "Đã quá hạn xử lý."}
                      </p>
                    )}
                    {!!(v.help_at || v.escalated_at) && (
                      <p className="customer-refund-support">
                        Đã báo hệ thống hỗ trợ.
                      </p>
                    )}
                  </Link>
                  <div className="customer-refund-card-footer">
                    <Link
                      className="text-button"
                      href={"/me/refunds/" + v.id}
                      onNavigate={() => list.remember(v.id)}
                    >
                      Xem chi tiết
                      <ChevronRight size={15} />
                    </Link>
                    {canConfirmRefund(v) && (
                      <button
                        type="button"
                        className="button customer-refund-primary"
                        onClick={() => {
                          previousGroup.current = customerRefundGroup(v);
                          setSelected({
                            id: v.id,
                            initial: v,
                            signal: ++nextSignal.current,
                          });
                        }}
                      >
                        <CircleCheck size={16} />
                        Xác nhận tiền hoàn
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          {list.items.length > 0 && (
            <div className="customer-refund-pagination">
              {list.nextCursor ? (
                <button
                  type="button"
                  className="button secondary"
                  disabled={list.loadingMore}
                  aria-busy={list.loadingMore}
                  onClick={() => void list.loadMore()}
                >
                  {list.loadingMore ? (
                    <>
                      <LoaderCircle size={16} className="spin" />
                      Đang tải…
                    </>
                  ) : (
                    "Tải thêm"
                  )}
                </button>
              ) : (
                <p>Đã hiển thị tất cả yêu cầu trong mục này.</p>
              )}
            </div>
          )}
          {selected && selectedValue && (
            <CustomerReceiptControls
              value={selectedValue}
              onChange={list.reload}
              compact
              hideTrigger
              openSignal={selected.signal}
              onDismiss={() => setSelected(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
function RefundDetail({ id }: { id: string }) {
  const { user, revision } = useApp(),
    router = useRouter();
  const load = useLoad<RefundPage>("me/refunds/" + id, [revision]);
  const value = load.data?.items[0];
  const [history, setHistory] = useState(false);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) load.revalidate();
    };
    const timer = setInterval(tick, 30000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load.revalidate]);
  function back() {
    const origin = user && refundOrigins.get(user.id);
    if (origin?.id === id && window.history.length > 1) router.back();
    else
      router.replace(
        "/me/refunds?tab=" + (value ? customerRefundGroup(value) : "active"),
        { transitionTypes: ["page-back"] },
      );
  }
  return (
    <div className="customer-refunds customer-refunds-v2">
      <Header
        title={value?.chef_name || "Chi tiết yêu cầu"}
        subtitle={value ? "Yêu cầu của đơn #" + value.code : undefined}
        onBack={back}
      />
      {load.error && (
        <Notice error>
          {load.error}{" "}
          <button className="text-button" onClick={load.reload}>
            Thử lại
          </button>
        </Notice>
      )}
      {!load.data && !load.error ? (
        <BrandLoading label="Đang tải yêu cầu…" />
      ) : load.data?.enabled === false ? (
        <Empty
          title="Chức năng đang tạm dừng"
          body="Vui lòng liên hệ Trung tâm trợ giúp."
        />
      ) : (
        value && (
          <>
            <section className="customer-refund-summary">
              <span>
                {value.kind === "REFUND" || value.resolution_type === "REFUNDED"
                  ? "Khoản cần hoàn"
                  : "Số tiền đối soát"}
              </span>
              <strong>
                <AnimatedValue>{money(Number(value.amount))}</AnimatedValue>
              </strong>
              <Status value={value} />
              <Deadline value={value} />
            </section>
            <section className="customer-refund-section">
              <h2>
                {customerRefundGroup(value) === "confirm"
                  ? "Xác nhận tiền hoàn"
                  : "Tình trạng yêu cầu"}
              </h2>
              <ReceiptText value={value} />
              {value.confirmed_at && (
                <p className="customer-refund-meta">
                  Phản hồi của bạn · {date(value.confirmed_at, true)}
                </p>
              )}
              {!!(value.help_at || value.escalated_at) && (
                <p className="customer-refund-support">
                  Đã báo hệ thống hỗ trợ. Bạn không cần gửi lại yêu cầu.
                </p>
              )}
              <CustomerReceiptControls value={value} onChange={load.reload} />
            </section>
            <section className="customer-refund-section">
              <h2>Chứng từ từ bếp</h2>
              {value.evidence_asset_id ? (
                <>
                  <p className="customer-refund-description">
                    {value.resolution_note ||
                      "Bếp đã gửi chứng từ để hệ thống kiểm tra."}
                  </p>
                  {value.submitted_at && (
                    <p className="customer-refund-meta">
                      Gửi ngày {date(value.submitted_at, true)}
                    </p>
                  )}
                  <a
                    className="text-button customer-refund-file"
                    href={"/api/files/" + value.evidence_asset_id}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FileText size={16} />
                    Xem chứng từ
                    <ChevronRight size={15} />
                  </a>
                </>
              ) : (
                <p className="customer-refund-description">
                  Bếp chưa gửi chứng từ.
                </p>
              )}
              {value.review_note && (
                <p className="customer-refund-review-note">
                  Kết quả kiểm tra · {value.review_note}
                </p>
              )}
            </section>
            <section className="customer-refund-section">
              <h2>Tiến trình</h2>
              <RefundTimeline value={value} />
              {(value.events?.length || 0) + 1 > 4 && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setHistory(true)}
                >
                  Xem toàn bộ
                  <ChevronRight size={15} />
                </button>
              )}
              <Disclosure title="Thông tin yêu cầu">
                <dl className="customer-refund-info">
                  <dt>Loại yêu cầu</dt>
                  <dd>{PAYMENT_REQUEST_KINDS[value.kind] || "Đối soát"}</dd>
                  <dt>Lý do</dt>
                  <dd>{value.note}</dd>
                  <dt>Số điện thoại liên hệ</dt>
                  <dd>{value.contact_phone || "Chưa có"}</dd>
                  <dt>Ngày tạo</dt>
                  <dd>{date(value.created_at, true)}</dd>
                </dl>
              </Disclosure>
            </section>
            <Link
              className="text-button customer-refund-order-link"
              href={"/orders/" + value.order_id}
            >
              Xem đơn hàng
              <ChevronRight size={17} />
            </Link>
            {history && (
              <UserSheet
                title="Tiến trình yêu cầu"
                className="customer-refund-sheet"
                onClose={() => setHistory(false)}
              >
                <div className="user-sheet-content">
                  <RefundTimeline value={value} all />
                </div>
              </UserSheet>
            )}
          </>
        )
      )}
    </div>
  );
}
