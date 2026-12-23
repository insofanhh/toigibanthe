"use client";
import {
  Settings,
  MapPin,
  Ticket,
  HelpCircle,
  ShieldCheck,
  ChefHat,
  ChevronRight,
  LogOut,
} from "lucide-react";
import { useApp } from "./providers";
import { PageTitle, NeedLogin } from "./app";
import { Link } from "./page-motion";
import { RefundProfileLink } from "./customer-refunds";
import { UserAvatar } from "./user-avatar";
export function CustomerProfile() {
  const { user, chef, logout, toast, inboxCounts } = useApp();
  if (!user) return <NeedLogin />;
  return (
    <div className="user-profile">
      <PageTitle title="Tôi" />
      <div className="profile-top panel">
        <UserAvatar
          name={user.name}
          src={user.avatar_url}
          className="profile-avatar"
        />
        <div>
          <h2>{user.name}</h2>
          <p>{user.phone || user.email}</p>
        </div>
        <Link href="/me/settings" className="text-button">
          Sửa
        </Link>
      </div>
      <div className="profile-menu panel">
        <RefundProfileLink />
        {(
          [
            ["/me/addresses", "Địa chỉ giao hàng", MapPin],
            ["/me/vouchers", "Voucher", Ticket],
            ["/me/settings", "Cài đặt", Settings],
          ] as const
        ).map(([href, label, Icon]) => (
          <Link key={String(href)} href={href as string}>
            <Icon size={20} />
            <span>{label as string}</span>
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
      <div className="profile-menu panel">
        <Link href="/help">
          <HelpCircle size={20} />
          <span>Trung tâm trợ giúp</span>
          <ChevronRight size={17} />
        </Link>
        <Link href="/privacy">
          <ShieldCheck size={20} />
          <span>Chính sách & bảo mật</span>
          <ChevronRight size={17} />
        </Link>
      </div>
      <div className="profile-menu panel">
        {user.role === "admin" && (
          <Link href="/admin">
            <ShieldCheck size={20} />
            <span>Quản trị hệ thống</span>
            <ChevronRight size={17} />
          </Link>
        )}
        <Link href={chef?.status === "approved" ? "/chef" : "/chef/apply"}>
          <ChefHat size={20} />
          {inboxCounts.chef > 0 && (
            <i
              className="inbox-cross-dot"
              aria-label="Có thông báo bếp chưa đọc"
            />
          )}
          <span>
            {chef?.status === "approved"
              ? "Bếp của tôi"
              : chef?.status === "pending"
                ? "Hồ sơ bếp chờ duyệt"
                : chef?.status === "suspended"
                  ? "Bếp đã tạm ngưng"
                  : "Đăng ký mở bếp"}
          </span>
          <ChevronRight size={17} />
        </Link>
      </div>
      <button
        className="user-logout text-button"
        onClick={async () => {
          try {
            await logout();
          } catch (e) {
            toast((e as Error).message);
          }
        }}
      >
        <LogOut size={18} />
        Đăng xuất
      </button>
    </div>
  );
}
