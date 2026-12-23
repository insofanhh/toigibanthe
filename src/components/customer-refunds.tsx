"use client";
import { useSearchParams } from "next/navigation";
import { RotateCcw, ChevronRight } from "lucide-react";
import { useApp } from "./providers";
import { useLoad, PageTitle, NeedLogin, Notice, Empty } from "./app";
import { Link } from "./page-motion";
import { BrandLoading } from "./brand-loading";
import { ReceiptStatus } from "./refund-case-actions";
import { PaymentRequestList } from "./payment-requests";
import { money, parseUTC, PAYMENT_REQUEST_STATUSES } from "@/lib/domain";
const tabs = [
  ["active", "Đang xử lý"],
  ["confirm", "Cần xác nhận"],
  ["history", "Lịch sử"],
] as const;
export function RefundProfileLink() {
  const { user, revision } = useApp();
  const { data } = useLoad(user ? "me/refunds" : null, [revision]);
  if (data?.enabled === false) return null;
  return (
    <Link href="/me/refunds">
      <RotateCcw size={20} />
      <span>Đối soát & hoàn tiền</span>
      {!!data?.counts?.confirm && (
        <b className="refund-count">{data.counts.confirm}</b>
      )}
      <ChevronRight size={17} />
    </Link>
  );
}
export function CustomerRefunds({ id }: { id?: string }) {
  const { user, revision } = useApp(),
    params = useSearchParams();
  const tab = params.get("tab"),
    cursor = params.get("cursor");
  const query = new URLSearchParams({
    ...(tab ? { tab } : {}),
    ...(cursor ? { cursor } : {}),
  });
  const { data, error, reload, revalidate } = useLoad(
    user ? "me/refunds" + (id ? "/" + id : "?" + query) : null,
    [revision],
  );
  if (!user) return <NeedLogin />;
  if (data?.enabled === false)
    return (
      <>
        <PageTitle title="Đối soát & hoàn tiền" back />
        <Empty title="Chức năng đang tạm dừng">
          <p>Vui lòng liên hệ Trung tâm trợ giúp nếu cần hỗ trợ.</p>
          <Link className="button" href="/help">
            Trung tâm trợ giúp
          </Link>
        </Empty>
      </>
    );
  const value = data?.items?.[0];
  return (
    <div className="customer-refunds">
      <PageTitle
        title={id ? "Chi tiết hoàn tiền" : "Đối soát & hoàn tiền"}
        back
      />
      {error && (
        <Notice error>
          {error}
          <button className="text-button" onClick={reload}>
            Thử lại
          </button>
        </Notice>
      )}
      {!data && !error ? (
        <BrandLoading label="Đang tải yêu cầu…" />
      ) : id ? (
        value && (
          <>
            <div className="panel">
              <div className="spread">
                <h2>{value.chef_name}</h2>
                <span className="status" data-status={value.status}>
                  {PAYMENT_REQUEST_STATUSES[value.status]}
                </span>
              </div>
              <p>
                Đơn #{value.code} · {money(Number(value.amount))}
              </p>
              <Link className="text-button" href={"/orders/" + value.order_id}>
                Xem đơn
              </Link>
            </div>
            <PaymentRequestList
              orderId={value.order_id}
              values={[value]}
              isChef={false}
              canResolve={false}
              onChange={reload}
            />
            <div className="panel refund-timeline">
              <h2>Tiến trình</h2>
              <article>
                <strong>Đã tạo yêu cầu</strong>
                <small>
                  {parseUTC(value.created_at).toLocaleString("vi-VN", {
                    timeZone: "Asia/Ho_Chi_Minh",
                  })}
                </small>
              </article>
              {value.events?.map((e: any) => (
                <article key={e.id}>
                  <strong>
                    {(
                      {
                        RECEIPT: "Khách phản hồi",
                        SUBMIT: "Bếp gửi chứng từ",
                        REVIEW: "Admin kiểm tra",
                        DISPUTE: "Yêu cầu kiểm tra lại",
                        DISPUTE_REVIEW: "Kết quả kiểm tra",
                      } as Record<string, string>
                    )[e.action] || "Cập nhật"}
                  </strong>
                  <small>
                    {parseUTC(e.created_at).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </small>
                </article>
              ))}
            </div>
          </>
        )
      ) : (
        data && (
          <>
            <nav className="tabs refund-tabs" aria-label="Nhóm đối soát">
              {tabs.map(([key, title]) => (
                <Link
                  key={key}
                  href={"/me/refunds?tab=" + key}
                  className={data.tab === key ? "active" : ""}
                  aria-current={data.tab === key ? "page" : undefined}
                >
                  {title}
                  <span>{data.counts[key]}</span>
                </Link>
              ))}
            </nav>
            {!data.items.length ? (
              <Empty title="Chưa có yêu cầu trong mục này">
                <p className="muted">
                  Yêu cầu hoàn tiền sau hủy đơn sẽ xuất hiện tại đây.
                </p>
              </Empty>
            ) : (
              data.items.map((v: any) => (
                <Link
                  className="panel refund-list-card"
                  key={v.id}
                  href={"/me/refunds/" + v.id}
                >
                  <div className="spread">
                    <h2>{v.chef_name}</h2>
                    <strong>{money(Number(v.amount))}</strong>
                  </div>
                  <p className="muted small">
                    Đơn #{v.code} ·{" "}
                    {parseUTC(v.created_at).toLocaleDateString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </p>
                  <div className="spread">
                    <span className="status" data-status={v.status}>
                      {PAYMENT_REQUEST_STATUSES[v.status] || v.status}
                    </span>
                    <ChevronRight size={18} />
                  </div>
                  <ReceiptStatus value={v} />
                </Link>
              ))
            )}
            <div className="refund-button-row">
              {cursor && (
                <Link
                  className="button secondary"
                  href={"/me/refunds?tab=" + data.tab}
                >
                  Về đầu danh sách
                </Link>
              )}
              {data.nextCursor && (
                <Link
                  className="button secondary"
                  href={
                    "/me/refunds?" +
                    new URLSearchParams({
                      tab: data.tab,
                      cursor: data.nextCursor,
                    })
                  }
                >
                  Trang tiếp theo
                </Link>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}
