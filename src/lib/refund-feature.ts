import { AppError } from "./http";
export function refundTrackingEnabled() {
  return process.env.REFUND_TRACKING_ENABLED !== "false";
}
export function requireRefundTracking() {
  if (!refundTrackingEnabled())
    throw new AppError(
      "Chức năng phản hồi hoàn tiền đang tạm dừng. Vui lòng liên hệ hỗ trợ.",
      503,
    );
}
