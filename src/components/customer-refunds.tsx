"use client";
import { RotateCcw, ChevronRight } from "lucide-react";
import { useApp } from "./providers";
import { useLoad } from "./app";
import { Link } from "./page-motion";
import { CustomerRefundPage } from "./customer-refunds-page";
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
  return <CustomerRefundPage id={id} />;
}
