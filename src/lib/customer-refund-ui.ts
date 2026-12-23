import { money, parseUTC } from "./domain";
export type RefundTab = "active" | "confirm" | "history";
export type RefundEntry = {
  id: string;
  order_id: string;
  code: string;
  chef_name: string;
  amount: number;
  kind: string;
  status: string;
  created_at: string;
  group_id?: RefundTab;
  note?: string;
  contact_phone?: string;
  receipt_response?: string;
  received_amount?: number | null;
  receipt_eligible?: number;
  refund_tracking_enabled?: number;
  case_version?: number;
  amount_version?: number;
  disputed?: number;
  dispute_reason?: string;
  confirmed_at?: string;
  due_at?: string | null;
  overdue?: number;
  held?: number;
  help_at?: string | null;
  escalated_at?: string | null;
  evidence_asset_id?: string;
  evidence_name?: string;
  resolution_type?: string;
  resolution_note?: string;
  submitted_at?: string;
  review_note?: string;
  reviewed_at?: string;
  events?: {
    id: string;
    action: string;
    created_at: string;
    detail: unknown;
  }[];
};
export const refundClosed = (v: RefundEntry) =>
  ["REFUNDED", "RESOLVED"].includes(v.status);
export function customerRefundGroup(v: RefundEntry): RefundTab {
  if (v.group_id) return v.group_id;
  if (v.disputed) return "active";
  if (refundClosed(v)) return "history";
  return v.status === "REVIEW" &&
    v.resolution_type === "REFUNDED" &&
    !!v.evidence_asset_id &&
    Number(v.amount) > 0 &&
    (!v.receipt_response || v.receipt_response === "UNKNOWN")
    ? "confirm"
    : "active";
}
export const canConfirmRefund = (v: RefundEntry) =>
  Boolean(
    v.receipt_eligible &&
    v.refund_tracking_enabled !== 0 &&
    !v.disputed &&
    v.receipt_response !== "FULL",
  );
export function customerRefundState(v: RefundEntry) {
  const full = v.receipt_response === "FULL";
  let label: string,
    tone: "purple" | "amber" | "green" | "neutral" | "blue",
    description: string;
  if (v.disputed) {
    label = "Đang kiểm tra lại";
    tone = "purple";
    description = "Hệ thống đang kiểm tra phản hồi của bạn.";
  } else if (refundClosed(v)) {
    label = "Đã xử lý";
    tone = full ? "green" : "neutral";
    description = full
      ? "Bạn đã xác nhận nhận đủ tiền."
      : "Hệ thống đã duyệt hồ sơ.";
  } else if (customerRefundGroup(v) === "confirm") {
    label = "Cần xác nhận";
    tone = "amber";
    description = "Bếp đã gửi chứng từ. Xác nhận khoản tiền bạn đã nhận.";
  } else if (full) {
    label = v.status === "OPEN" ? "Chờ chứng từ" : "Chờ hệ thống duyệt";
    tone = "blue";
    description =
      v.status === "OPEN"
        ? "Bạn đã nhận đủ tiền. Bếp đang bổ sung chứng từ."
        : "Bạn đã xác nhận nhận đủ tiền.";
  } else {
    label = v.status === "REVIEW" ? "Chờ hệ thống duyệt" : "Chờ bếp xử lý";
    tone = v.status === "REVIEW" ? "blue" : "amber";
    description =
      v.status === "REVIEW"
        ? "Hệ thống đang kiểm tra chứng từ từ bếp."
        : "Bếp đang xử lý yêu cầu của bạn.";
  }
  const received =
    v.receipt_response === "PARTIAL"
      ? `Đã nhận ${money(Number(v.received_amount) || 0)} · Còn thiếu ${money(Math.max(0, Number(v.amount) - (Number(v.received_amount) || 0)))}`
      : v.receipt_response === "NOT_RECEIVED"
        ? "Bạn báo chưa nhận tiền."
        : "";
  return { label, tone, description, received };
}
export function partialRefundValid(value: string, amount: number) {
  return (
    value.trim() !== "" &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) > 0 &&
    Number(value) < amount
  );
}
export function refundVersion(v: RefundEntry) {
  return [
    v.id,
    v.case_version || 0,
    v.amount_version || 1,
    Number(v.amount),
    v.status,
    v.disputed || 0,
    v.receipt_response || "UNKNOWN",
    v.receipt_eligible || 0,
  ].join(":");
}
export function mergeCustomerRefunds(items: RefundEntry[], tab: RefundTab) {
  const map = new Map(items.map((v) => [v.id, v]));
  return [...map.values()]
    .filter((v) => customerRefundGroup(v) === tab)
    .sort(
      (a, b) =>
        parseUTC(b.created_at).getTime() - parseUTC(a.created_at).getTime() ||
        b.id.localeCompare(a.id),
    );
}
