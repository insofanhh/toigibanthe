import { randomUUID } from "node:crypto";
import { exec, rows, sqlDate, transaction, type DB } from "./db";
import { AppError } from "./http";
import { queueNotificationPush } from "./push";
import {
  ensureNotificationSchema,
  notificationSource,
  notificationScopeSQL,
  notificationEventSQL,
} from "./notification-schema";
import {
  emptyInboxCounts,
  notificationGroup,
  notificationDestination,
  type InboxScope,
  type NotificationScope,
} from "./notification-domain";

type NotificationOptions = {
  scope?: NotificationScope;
  eventType?: string;
  orderId?: string;
  priority?: "normal" | "high";
  type?: "chef-application";
  alertId?: string;
};
export async function authorizeInbox(
  user: { id: string; role: string },
  scope: InboxScope,
) {
  if (scope === "admin" && user.role !== "admin")
    throw new AppError("Bạn không có quyền xem thông báo này.", 403);
  if (scope === "chef") {
    if (!["chef", "admin"].includes(user.role))
      throw new AppError("Bạn không có quyền xem thông báo bếp.", 403);
    const [chef] = await rows(
      "SELECT id FROM chefs WHERE user_id=? AND status='approved'",
      [user.id],
    );
    if (!chef)
      throw new AppError("Bếp chưa được duyệt hoặc đang tạm ngưng.", 403);
  }
}
const scopeWhere = (scope?: InboxScope) =>
  scope ? ` AND ${notificationScopeSQL} IN (?, 'shared')` : "";
const inboxGroupSQL = (scope: InboxScope) =>
  scope === "chef"
    ? `CASE WHEN ${notificationEventSQL}='CHEF_PHONE_REMINDER' THEN 'system'
       WHEN ${notificationEventSQL} LIKE 'REFUND%' OR ${notificationEventSQL}='PAYMENT_REVIEW' THEN 'reconciliation'
       WHEN n.category='order' THEN 'order' ELSE 'system' END`
    : "CASE WHEN n.category='order' THEN 'order' WHEN n.category='promotion' THEN 'promotion' ELSE 'news' END";
export async function unreadNotificationCounts(
  userId: string,
  scope?: InboxScope,
) {
  await ensureNotificationSchema();
  const counts = emptyInboxCounts();
  for (const row of await rows<{
    inbox_group: Exclude<keyof typeof counts, "total">;
    count: number;
  }>(
    `SELECT ${inboxGroupSQL(scope || "customer")} inbox_group,COUNT(*) count FROM ${notificationSource} WHERE n.user_id=? AND n.is_read=FALSE${scopeWhere(scope)} GROUP BY inbox_group`,
    [userId, ...(scope ? [scope] : [])],
  )) {
    counts[row.inbox_group] += Number(row.count);
    counts.total += Number(row.count);
  }
  return counts;
}
export async function notificationCounts(userId: string) {
  const [customer, chef, admin] = await Promise.all(
    ["customer", "chef", "admin"].map((scope) =>
      unreadNotificationCounts(userId, scope as InboxScope),
    ),
  );
  return { customer, chef, admin };
}
export async function notificationList(
  userId: string,
  scope: InboxScope,
  tab?: string,
  cursor?: string,
  open?: string,
) {
  await ensureNotificationSchema();
  const selected = `SELECT n.*, ${notificationScopeSQL} scope,${notificationEventSQL} event_type,nc.order_id,nc.priority,no.code order_code,no.total order_total,no.recipient order_recipient,(SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id=no.id) order_quantity,nch.name chef_name,
   (SELECT oi.image_url FROM order_items oi WHERE oi.order_id=no.id ORDER BY oi.id LIMIT 1) image_url
   FROM ${notificationSource} WHERE n.user_id=?${scopeWhere(scope)}`;
  const values: unknown[] = [userId, scope];
  let boundary = "";
  if (cursor) {
    const [anchor] = await rows<{ created_at: string; id: string }>(
      "SELECT id,created_at FROM notifications WHERE id=? AND user_id=?",
      [cursor, userId],
    );
    if (!anchor) throw new AppError("Mốc thông báo không hợp lệ.");
    boundary = " AND (n.created_at < ? OR (n.created_at=? AND n.id<?))";
    values.push(anchor.created_at, anchor.created_at, anchor.id);
  }
  if (tab) {
    boundary += ` AND (${inboxGroupSQL(scope)})=?`;
    values.push(tab);
  }
  const list = await rows<any>(
    selected + boundary + " ORDER BY n.created_at DESC,n.id DESC LIMIT 21",
    values,
  );
  const hasMore = list.length > 20;
  if (hasMore) list.pop();
  const opened = open
    ? (await rows<any>(selected + " AND n.id=?", [userId, scope, open]))[0]
    : null;
  const decorate = (row: any) => {
    const n =
      row.event_type === "CHEF_PHONE_REMINDER"
        ? {
            ...row,
            category: "system",
            image_url: null,
            order_recipient: null,
            order_code: null,
          }
        : row;
    return {
      ...n,
      href: notificationDestination(n),
      group: notificationGroup(n, scope),
    };
  };
  return {
    notifications: list.map(decorate),
    opened: opened ? decorate(opened) : null,
    hasMore,
    nextCursor: hasMore ? list.at(-1)?.id : null,
    unreadCounts: await unreadNotificationCounts(userId, scope),
  };
}
export async function notificationReadStates(userId: string, ids: string[]) {
  if (!ids.length) return { notifications: [] };
  return {
    notifications: await rows(
      "SELECT id,is_read FROM notifications WHERE user_id=? AND id IN (?)",
      [userId, ids],
    ),
  };
}
async function emitRead(db: DB, userId: string) {
  await exec(
    "INSERT INTO realtime_outbox VALUES (?,?,?,?,NULL)",
    [
      randomUUID(),
      userId,
      JSON.stringify({ type: "notification-read" }),
      sqlDate(),
    ],
    db,
  );
}
export async function readNotification(userId: string, notificationId: string) {
  await transaction(async (db) => {
    const [notification] = await rows(
      "SELECT id FROM notifications WHERE id=? AND user_id=? FOR UPDATE",
      [notificationId, userId],
      db,
    );
    if (!notification) throw new AppError("Không tìm thấy thông báo.", 404);
    const changed = await exec(
      "UPDATE notifications SET is_read=TRUE WHERE id=? AND user_id=? AND is_read=FALSE",
      [notificationId, userId],
      db,
    );
    if (changed.affectedRows) await emitRead(db, userId);
  });
  return {
    ok: true,
    notificationId,
    unreadCounts: await unreadNotificationCounts(userId, "customer"),
    scopedCounts: await notificationCounts(userId),
  };
}
export async function readAllNotifications(
  userId: string,
  scope: InboxScope,
  tab?: string,
) {
  await ensureNotificationSchema();
  await transaction(async (db) => {
    const changed = await exec(
      `UPDATE ${notificationSource} SET n.is_read=TRUE WHERE n.user_id=? AND n.is_read=FALSE${scopeWhere(scope)}${tab ? ` AND (${inboxGroupSQL(scope)})=?` : ""}`,
      [userId, scope, ...(tab ? [tab] : [])],
      db,
    );
    if (changed.affectedRows) await emitRead(db, userId);
  });
  return { ok: true, scopedCounts: await notificationCounts(userId) };
}
export async function notifyOrderAdmins(
  db: DB,
  orderId: string,
  eventType: string,
  title: string,
  body: string,
  href: string,
) {
  const admins = await rows<{ id: string }>(
    "SELECT id FROM users WHERE role='admin' AND active=TRUE",
    [],
    db,
  );
  for (const admin of admins)
    await notify(db, admin.id, "order", title, body, href, {
      scope: "admin",
      orderId,
      eventType,
    });
}

export async function notify(
  db: DB,
  userId: string,
  category: string,
  title: string,
  body: string,
  href: string,
  options: NotificationOptions = {},
) {
  await ensureNotificationSchema();
  const id = randomUUID(),
    created = sqlDate();
  const orderId =
    options.orderId || /^\/orders\/([\w-]+)$/.exec(href)?.[1] || null;
  let scope = options.scope;
  if (!scope && orderId) {
    const [order] = await rows<{ user_id: string; chef_user_id: string }>(
      "SELECT o.user_id,c.user_id chef_user_id FROM orders o JOIN chefs c ON c.id=o.chef_id WHERE o.id=?",
      [orderId],
      db,
    );
    scope =
      order?.user_id === userId
        ? "customer"
        : order?.chef_user_id === userId
          ? "chef"
          : undefined;
  }
  scope ||= href.startsWith("/admin")
    ? "admin"
    : href.startsWith("/chef")
      ? "chef"
      : "customer";
  const eventType =
    options.eventType ||
    (category === "order"
      ? "ORDER_UPDATE"
      : category === "promotion"
        ? "PROMOTION"
        : "SYSTEM");
  const priority =
    options.priority || (category === "order" ? "high" : "normal");
  await exec(
    "INSERT INTO notifications VALUES (?,?,?,?,?,?,?,?)",
    [id, userId, category, title, body, href, false, created],
    db,
  );
  await exec(
    "INSERT INTO notification_context (notification_id,scope,event_type,order_id,priority) VALUES (?,?,?,?,?)",
    [id, scope, eventType, orderId, priority],
    db,
  );
  await exec(
    "INSERT INTO realtime_outbox VALUES (?,?,?,?,NULL)",
    [
      randomUUID(),
      userId,
      JSON.stringify({
        type: "notification",
        id,
        scope,
        category,
        eventType,
        priority,
        title,
        body,
        href: notificationDestination({ scope, href }),
        created_at: created,
        ...(options.type
          ? { adminAlert: { type: options.type, alertId: options.alertId } }
          : {}),
      }),
      created,
    ],
    db,
  );
  await queueNotificationPush(db, userId, id, category);
  return id;
}
