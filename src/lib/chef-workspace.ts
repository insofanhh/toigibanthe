import { ensureProductDeletionSchema } from "./product-deletion-schema";
import { assertProductNotDeleted, lockProductChef } from "./product-deletions";
import { rows, exec, transaction, sqlDate } from "./db";
import { orderSQL, orderCards, expireOrders, type OrderRecord } from "./orders";
import { ownedChef } from "./manage";
import { ensurePaymentRequestSchema } from "./payment-request-store";
import { ensurePreorderSchema } from "./preorder-schema";
import { serviceDate, cutoffAt, type Actor } from "./domain";
import { catalogChanged } from "./preorders";
import { AppError } from "./http";
import { z } from "zod";
import { randomUUID } from "node:crypto";

// These expressions mirror orderTiming(). All snapshots and comparisons use UTC.
const dispatch = `CASE WHEN r.was_preorder=1 AND r.delivery_starts_at IS NOT NULL AND r.scheduled_opens_at IS NOT NULL
 THEN CASE WHEN r.early_allowed=1 THEN r.scheduled_opens_at ELSE
 GREATEST(r.scheduled_opens_at,TIMESTAMPADD(SECOND,-GREATEST(0,COALESCE(r.route_duration_seconds,900)),r.delivery_starts_at)) END
 ELSE r.created_at END`;
const cook = `CASE WHEN r.was_preorder=1 AND r.delivery_starts_at IS NOT NULL AND r.scheduled_opens_at IS NOT NULL
 THEN GREATEST(r.scheduled_opens_at,TIMESTAMPADD(MINUTE,-GREATEST(0,COALESCE(r.prep_minutes,25)),(${dispatch})))
 ELSE COALESCE(r.payment_confirmed_at,r.created_at) END`;
const needs = `(w.status='PAID' OR (w.status='PLACED' AND w.automatic_payment=0) OR
 (w.status='ACCEPTED' AND w.payment_status IN ('PAID_AUTO','PAID_MANUAL') AND w.cook_at<=?) OR w.status IN ('PREPARING','DELIVERING'))`;
const filters: Record<string, string> = {
  needs,
  all: "1",
  active: "w.status IN ('PLACED','PAID','ACCEPTED','PREPARING','DELIVERING')",
  preorder:
    "w.was_preorder=1 AND w.status IN ('PLACED','PAID','ACCEPTED','PREPARING','DELIVERING')",
  history:
    "w.status IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED','DELIVERED')",
  completed: "w.status='COMPLETED'",
  payment: "w.status='PLACED'",
  paid: "w.status='PAID'",
  upcoming: "w.status='ACCEPTED'",
  preparing: "w.status='PREPARING'",
  delivering: "w.status='DELIVERING'",
  delivered: "w.status='DELIVERED'",
  refunds:
    "EXISTS(SELECT 1 FROM payment_exceptions pe JOIN payment_request_details pr ON pr.exception_id=pe.id WHERE pr.order_id=w.id AND pe.status IN ('OPEN','REVIEW'))",
};
export async function chefWorkOrders(user: Actor, params: URLSearchParams) {
  await expireOrders();
  await ensurePreorderSchema();
  await ensurePaymentRequestSchema();
  const chef = await ownedChef(user),
    now = sqlDate(),
    today = serviceDate();
  const base = `SELECT r.*,(${cook}) cook_at,(${dispatch}) dispatch_at FROM (${orderSQL} WHERE c.user_id=?) r`;
  const source = `(${base}) w`;
  const filter = Object.hasOwn(filters, params.get("filter") || "")
    ? params.get("filter")!
    : "needs";
  const page = Math.min(
    100000,
    Math.max(1, Math.floor(Number(params.get("page"))) || 1),
  );
  const search = (params.get("q") || "").trim().slice(0, 100),
    date = params.get("date") || "";
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new AppError("Ngày lọc không hợp lệ.");
  const extra: string[] = [],
    args: unknown[] = [user.id];
  if (filter === "needs") args.push(now);
  if (search) {
    extra.push("(w.code LIKE ? ESCAPE '=' OR w.recipient LIKE ? ESCAPE '=')");
    const s = "%" + search.replace(/[=%_]/g, (m) => "=" + m) + "%";
    args.push(s, s);
  }
  if (date) {
    extra.push(
      filter === "completed"
        ? "DATE(TIMESTAMPADD(HOUR,7,COALESCE((SELECT MAX(ev.created_at) FROM order_events ev WHERE ev.order_id=w.id AND ev.status='COMPLETED'),w.updated_at)))=?"
        : "COALESCE(w.service_date,DATE(TIMESTAMPADD(HOUR,7,w.created_at)))=?",
    );
    args.push(date);
  }
  const where = [filters[filter], ...extra].join(" AND ");
  const order = ["history", "all"].includes(filter)
    ? "w.created_at DESC,w.id DESC"
    : `CASE WHEN w.delivery_ends_at<? AND w.status IN ('ACCEPTED','PREPARING','DELIVERING') THEN 0 ELSE 1 END,
      CASE WHEN w.status IN ('PLACED','PAID') THEN w.created_at WHEN w.status='PREPARING' THEN w.dispatch_at WHEN w.status='DELIVERING' THEN COALESCE(w.delivery_starts_at,w.created_at) ELSE w.cook_at END,w.created_at,w.id`;
  const listArgs = [
    ...args,
    ...(["history", "all"].includes(filter) ? [] : [now]),
    20,
    (page - 1) * 20,
  ];
  const [list, [count], [counts], boundary, refunds, [revenue], shortages] =
    await Promise.all([
      rows<OrderRecord & { cook_at: string; dispatch_at: string }>(
        `SELECT w.* FROM ${source} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
        listArgs,
      ),
      rows<{ total: number }>(
        `SELECT COUNT(*) total FROM ${source} WHERE ${where}`,
        args,
      ),
      rows<Record<string, number>>(
        `SELECT SUM(${needs}) needs,SUM(w.was_preorder=1 AND w.status IN ('PLACED','PAID','ACCEPTED','PREPARING','DELIVERING')) preorder,
      SUM(w.status IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED','DELIVERED')) history,SUM(w.status='PLACED') payment,
      SUM(w.was_preorder=1 AND w.status IN ('ACCEPTED','PREPARING','DELIVERING') AND w.payment_status IN ('PAID_AUTO','PAID_MANUAL')) prepaid_orders,
      COALESCE(SUM(CASE WHEN w.was_preorder=1 AND w.status IN ('ACCEPTED','PREPARING','DELIVERING') AND w.payment_status IN ('PAID_AUTO','PAID_MANUAL') THEN w.total ELSE 0 END),0) prepaid_amount
      FROM ${source}`,
        [now, user.id],
      ),
      rows<{ at: string }>(
        `SELECT MIN(w.cook_at) at FROM ${source} WHERE w.status='ACCEPTED' AND w.cook_at>?`,
        [user.id, now],
      ),
      rows<any>(
        `SELECT o.id,o.code,e.status,e.kind,f.block_at<=UTC_TIMESTAMP(3) held,f.due_at,f.mandatory FROM payment_request_details pr JOIN payment_exceptions e ON e.id=pr.exception_id JOIN orders o ON o.id=pr.order_id LEFT JOIN refund_followups f ON f.exception_id=e.id WHERE o.chef_id=? AND e.status IN ('OPEN','REVIEW') ORDER BY held DESC,f.due_at,o.id`,
        [chef.id],
      ),
      rows<any>(
        `SELECT COUNT(*) count,COALESCE(SUM(o.total),0) total FROM orders o WHERE o.chef_id=? AND o.status='COMPLETED' AND
      COALESCE((SELECT MAX(ev.created_at) FROM order_events ev WHERE ev.order_id=o.id AND ev.status='COMPLETED'),o.updated_at)>=? AND
      COALESCE((SELECT MAX(ev.created_at) FROM order_events ev WHERE ev.order_id=o.id AND ev.status='COMPLETED'),o.updated_at)<?`,
        [
          chef.id,
          sqlDate(cutoffAt(today, "00:00", 0)),
          sqlDate(new Date(cutoffAt(today, "00:00", 0).getTime() + 86400000)),
        ],
      ),
      rows<any>(
        `SELECT dm.id,p.name,dm.meal_id FROM daily_menu dm JOIN kitchen_sessions k ON k.id=dm.session_id JOIN products p ON p.id=dm.product_id WHERE k.chef_id=? AND k.service_date=? AND dm.stock=0 AND dm.enabled=TRUE AND dm.cutoff_at>? AND p.active=TRUE ORDER BY dm.cutoff_at LIMIT 5`,
        [chef.id, today, now],
      ),
    ]);
  return {
    orders: await orderCards(list),
    total: Number(count.total),
    page,
    pageSize: 20,
    counts,
    refunds,
    revenue,
    shortages,
    nextBoundary: boundary[0]?.at || null,
    serverNow: now,
  };
}

const stockInput = z.object({
  id: z.string().min(1),
  expectedStock: z.number().int().min(0),
  stock: z.number().int().min(0).max(1000),
});
export async function updateChefStock(user: Actor, input: unknown) {
  await ensureProductDeletionSchema();
  const b = stockInput.parse(input),
    chef = await ownedChef(user);
  if (chef.status !== "approved")
    throw new AppError("Bếp chưa được phép nhận đơn.", 403);
  return transaction(async (db) => {
    await lockProductChef(user, db);
    const [m] = await rows<any>(
      "SELECT dm.* FROM daily_menu dm JOIN kitchen_sessions k ON k.id=dm.session_id WHERE dm.id=? AND k.chef_id=? FOR UPDATE",
      [b.id, chef.id],
      db,
    );
    if (!m) throw new AppError("Không tìm thấy món trong thực đơn.", 404);
    await assertProductNotDeleted(m.product_id, db);
    if (m.cutoff_at <= sqlDate())
      throw new AppError("Bữa đã hết giờ nhận.", 409);
    if (Number(m.stock) !== b.expectedStock)
      throw new AppError(
        `Số suất vừa thay đổi, hiện còn ${m.stock}. Hãy mở lại để cập nhật.`,
        409,
      );
    await exec("UPDATE daily_menu SET stock=? WHERE id=?", [b.stock, b.id], db);
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "menu.stock.updated",
        b.id,
        JSON.stringify({ before: b.expectedStock, after: b.stock }),
        sqlDate(),
      ],
      db,
    );
    await catalogChanged(db);
    return { ok: true, stock: b.stock };
  });
}
