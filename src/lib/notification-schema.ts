import { exec } from "./db";
export const NOTIFICATION_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS notification_context (
    notification_id VARCHAR(36) PRIMARY KEY,
    scope VARCHAR(16) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    order_id VARCHAR(36), priority VARCHAR(12) NOT NULL DEFAULT 'normal',
    INDEX notification_scope(scope,notification_id), INDEX notification_order(order_id))`,
  `CREATE TABLE IF NOT EXISTS push_role_preferences (
    subscription_id VARCHAR(36) PRIMARY KEY,
    chef_orders BOOLEAN NOT NULL DEFAULT TRUE,
    chef_payments BOOLEAN NOT NULL DEFAULT TRUE,
    chef_preorders BOOLEAN NOT NULL DEFAULT TRUE,
    chef_refunds BOOLEAN NOT NULL DEFAULT TRUE,
    chef_system BOOLEAN NOT NULL DEFAULT TRUE,
    chef_promotions BOOLEAN NOT NULL DEFAULT FALSE)`,
] as const;
let ready: Promise<void> | null = null;
export function ensureNotificationSchema() {
  return (ready ||= (async () => {
    for (const sql of NOTIFICATION_SCHEMA) await exec(sql);
  })().catch((e) => {
    ready = null;
    throw e;
  }));
}
// Legacy rows are classified from ownership. Unknown historical messages remain shared.
export const notificationSource = `notifications n
 LEFT JOIN notification_context nc ON nc.notification_id=n.id
 LEFT JOIN orders no ON no.id=COALESCE(nc.order_id,CASE WHEN n.href LIKE '/orders/%' THEN SUBSTRING(n.href,9) ELSE NULL END)
 LEFT JOIN chefs nch ON nch.id=no.chef_id`;
export const notificationScopeSQL = `COALESCE(nc.scope,CASE
 WHEN n.href LIKE '/admin%' THEN 'admin'
 WHEN n.category='system' AND n.title='Hồ sơ bếp cập nhật' THEN 'customer'
 WHEN no.user_id=n.user_id THEN 'customer'
 WHEN nch.user_id=n.user_id OR n.href LIKE '/chef%' THEN 'chef'
 ELSE 'shared' END)`;
// Early phone reminders shared the refund event. Classify them on read so
// their original IDs, timestamps and read states are preserved.
export const notificationEventSQL = `CASE
 WHEN nc.scope='chef' AND nc.event_type='REFUND_WARNING' AND n.href='/me/settings'
   AND n.title='Bổ sung số liên hệ bếp' THEN 'CHEF_PHONE_REMINDER'
 WHEN nc.event_type IS NOT NULL THEN nc.event_type
 WHEN n.title LIKE '%hoàn tiền%' OR n.title LIKE '%bằng chứng%' OR n.title LIKE '%yêu cầu%đã xử lý%' THEN 'REFUND_UPDATE'
 WHEN n.title LIKE '%đối soát%' THEN 'PAYMENT_REVIEW'
 ELSE 'LEGACY' END`;
