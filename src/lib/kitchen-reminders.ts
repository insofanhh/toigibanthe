import { randomUUID } from "node:crypto";
import { exec, rows, sqlDate, transaction } from "./db";
import { ensureNotificationSchema } from "./notification-schema";
import { notify, notifyOrderAdmins } from "./notifications";
import { kitchenResponse, KITCHEN_REMINDER_MS } from "./order-timing";
import { kitchenAlertSQL, orderSQL, type OrderRecord } from "./orders";
import { ensurePreorderSchema } from "./preorder-schema";
import { ensureSePaySchema } from "./sepay-schema";

// Cron, the realtime worker and an open order can all reach the same boundary.
export async function checkKitchenResponse(id: string, now = new Date()) {
  await ensureNotificationSchema();
  return transaction(async (db) => {
    // Lock before reading the event history, including after waiting for another worker.
    const [locked] = await rows<{ status: string }>(
      "SELECT status FROM orders WHERE id=? FOR UPDATE",
      [id],
      db,
    );
    if (locked?.status !== "ACCEPTED") return null;
    const [o] = await rows<OrderRecord>(orderSQL + " WHERE o.id=?", [id], db);
    const alert = o && kitchenResponse(o, now.getTime())?.alert;
    if (!alert) return null;
    const late = alert === "COOK_OVERDUE";
    const href = "/orders/" + id;
    await exec(
      "INSERT INTO order_events (id,order_id,actor_id,status,note,created_at) VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        id,
        "system:kitchen",
        alert,
        late
          ? "Bếp chưa bắt đầu nấu. Khách có thể hủy và yêu cầu hoàn tiền."
          : "Hệ thống đã nhắc bếp bắt đầu nấu.",
        sqlDate(now),
      ],
      db,
    );
    await notify(
      db,
      o.chef_user_id,
      "order",
      late ? "Đơn trễ · Liên hệ khách" : "Đến giờ nấu",
      late
        ? `Đơn #${o.code} chưa được cập nhật. Hãy gọi khách trước khi nấu. Khách có thể hủy đơn.`
        : `Đơn #${o.code} đã thanh toán. Bấm “Bắt đầu nấu” khi chuẩn bị món hoặc liên hệ khách nếu không thể phục vụ.`,
      href,
      {
        scope: "chef",
        eventType: (o.was_preorder ? "PREORDER_" : "ORDER_") + alert,
      },
    );
    if (late) {
      await notify(
        db,
        o.user_id,
        "order",
        "Bếp chưa cập nhật đơn",
        `Đơn #${o.code} chưa chuyển sang đang nấu. Bạn có thể gọi bếp, tiếp tục chờ hoặc hủy và yêu cầu hoàn tiền.`,
        href,
        { scope: "customer", eventType: "ORDER_COOK_OVERDUE" },
      );
      await notifyOrderAdmins(
        db,
        id,
        "ORDER_COOK_OVERDUE",
        "Đơn đã trả tiền đang chờ bếp",
        `${o.chef_name} chưa bắt đầu nấu đơn #${o.code}. Liên hệ bếp để hỗ trợ khách.`,
        "/admin?tab=orders&order=" + id,
      );
    }
    return alert;
  });
}

export async function processKitchenReminders(now = new Date()) {
  await Promise.all([
    ensurePreorderSchema(),
    ensureSePaySchema(),
    ensureNotificationSchema(),
  ]);
  const result = { reminded: 0, overdue: 0 };
  const cutoff = sqlDate(new Date(now.getTime() - KITCHEN_REMINDER_MS));
  let cursor = "";
  // Skip future meals and previously escalated orders. Page past not-yet-due slots.
  while (result.reminded + result.overdue < 50) {
    const batch = await rows<OrderRecord>(
      `SELECT o.id,o.status,o.payment_status,o.payment_confirmed_at,o.updated_at,
        o.route_duration_seconds,d.was_preorder,d.starts_at delivery_starts_at,
        d.ends_at delivery_ends_at,d.opens_at scheduled_opens_at,
        CASE WHEN d.was_preorder THEN (SELECT MAX(p.prep_minutes) FROM order_items i
          JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) END prep_minutes,
        (${kitchenAlertSQL}) kitchen_alert
       FROM orders o LEFT JOIN order_delivery d ON d.order_id=o.id
       WHERE o.status='ACCEPTED' AND o.payment_status IN ('PAID_AUTO','PAID_MANUAL')
         AND o.id>? AND (COALESCE(o.payment_confirmed_at,o.updated_at)<=? OR d.ends_at<=?)
         AND (COALESCE(d.was_preorder,0)=0 OR d.opens_at<=?)
         AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id=o.id AND e.status='COOK_OVERDUE')
       ORDER BY o.id LIMIT 100`,
      [cursor, cutoff, sqlDate(now), sqlDate(now)],
    );
    for (const order of batch) {
      if (!kitchenResponse(order, now.getTime())?.alert) continue;
      const alert = await checkKitchenResponse(order.id, now);
      if (alert === "COOK_OVERDUE") result.overdue++;
      if (alert === "COOK_REMINDER") result.reminded++;
      if (result.reminded + result.overdue >= 50) break;
    }
    if (batch.length < 100) break;
    cursor = batch[batch.length - 1].id;
  }
  return result;
}
