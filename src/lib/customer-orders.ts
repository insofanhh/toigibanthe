import { z } from "zod";
import { rows, sqlDate } from "./db";
import { orderSQL, orderCards, expireOrders, type OrderRecord } from "./orders";
import { ensurePreorderSchema } from "./preorder-schema";
import { ensureSePaySchema } from "./sepay-schema";
import type { Actor } from "./domain";

export async function customerOrders(user: Actor, params: URLSearchParams) {
  await ensurePreorderSchema();
  await ensureSePaySchema();
  await expireOrders();
  const now = sqlDate();
  // Payment remains actionable even when delivery is tomorrow. Queues are exclusive.
  const history = "o.status IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED')";
  const scheduled =
    "o.status IN ('PAID','ACCEPTED') AND d.was_preorder=TRUE AND d.opens_at>?";
  const counts = (
    await rows<{ current: number; preorder: number; history: number }>(
      "SELECT SUM(NOT(" +
        history +
        ") AND NOT(COALESCE(" +
        scheduled +
        ",FALSE))) current,SUM(" +
        scheduled +
        ") preorder,SUM(" +
        history +
        ") history FROM orders o LEFT JOIN order_delivery d ON d.order_id=o.id WHERE o.user_id=?",
      [now, now, user.id],
    )
  )[0];
  const requested = z
    .enum(["current", "preorder", "history"])
    .optional()
    .parse(params.get("tab") || undefined);
  const tab =
    requested ||
    (Number(counts?.current)
      ? "current"
      : Number(counts?.preorder)
        ? "preorder"
        : "current");
  const requestedPage = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .parse(params.get("page") || 1);
  const where =
    tab === "history"
      ? history
      : tab === "preorder"
        ? scheduled
        : "NOT(" + history + ") AND NOT(COALESCE(" + scheduled + ",FALSE))";
  const count = Number(counts?.[tab] || 0),
    pageSize = 20,
    page = Math.min(requestedPage, Math.max(1, Math.ceil(count / pageSize)));
  const list = await rows<OrderRecord>(
    orderSQL +
      " WHERE o.user_id=? AND " +
      where +
      " ORDER BY CASE o.status WHEN 'PLACED' THEN 0 WHEN 'DELIVERED' THEN 1 ELSE 2 END,CASE WHEN o.status='PLACED' THEN o.expires_at ELSE COALESCE(d.starts_at,o.created_at) END " +
      (tab === "history" ? "DESC" : "ASC") +
      ",o.id LIMIT ? OFFSET ?",
    [
      user.id,
      ...(tab === "history" ? [] : [now]),
      pageSize,
      (page - 1) * pageSize,
    ],
  );
  return {
    orders: await orderCards(list),
    tab,
    page,
    pageSize,
    total: count,
    counts: {
      current: Number(counts?.current || 0),
      preorder: Number(counts?.preorder || 0),
      history: Number(counts?.history || 0),
    },
    serverNow: new Date().toISOString(),
  };
}
