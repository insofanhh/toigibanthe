import { parseUTC } from "./domain";

type ScheduledOrder = {
  was_preorder?: number | boolean;
  delivery_starts_at?: string | null;
  scheduled_opens_at?: string | null;
  route_duration_seconds?: number | null;
  prep_minutes?: number | null;
  early_allowed?: number | boolean;
};

// Both the order lock and the UI use the original order's delivery window.
export function orderTiming(order: ScheduledOrder) {
  if (
    !order.was_preorder ||
    !order.delivery_starts_at ||
    !order.scheduled_opens_at
  )
    return null;
  const opens = parseUTC(order.scheduled_opens_at).getTime();
  const starts = parseUTC(order.delivery_starts_at).getTime();
  const travel =
    Math.max(0, Number(order.route_duration_seconds ?? 900)) * 1000;
  const cook = Math.max(0, Number(order.prep_minutes ?? 25)) * 60000;
  const delivery = order.early_allowed ? opens : Math.max(opens, starts);
  const dispatch = Math.max(opens, delivery - travel);
  return {
    opens,
    starts,
    PREPARING: Math.max(opens, dispatch - cook),
    DELIVERING: dispatch,
    DELIVERED: delivery,
  };
}

export function earliestAction(order: ScheduledOrder, target: string) {
  const times = orderTiming(order);
  if (!times || !["PREPARING", "DELIVERING", "DELIVERED"].includes(target))
    return 0;
  return times[target as "PREPARING" | "DELIVERING" | "DELIVERED"];
}

export const KITCHEN_REMINDER_MS = 5 * 60_000;
export const KITCHEN_TIMEOUT_MS = 10 * 60_000;

type WaitingOrder = ScheduledOrder & {
  status: string;
  payment_status: string;
  payment_confirmed_at?: string | null;
  updated_at?: string;
  delivery_ends_at?: string | null;
  kitchen_alert?: string | null;
};

// Consent to an early delivery is optional, not a new deadline for the kitchen.
export function kitchenResponse(order: WaitingOrder, now: number) {
  if (
    order.status !== "ACCEPTED" ||
    !["PAID_AUTO", "PAID_MANUAL"].includes(order.payment_status)
  )
    return null;
  const confirmed = order.payment_confirmed_at || order.updated_at;
  if (!confirmed) return null;
  const paidAt = parseUTC(confirmed).getTime();
  const schedule = orderTiming({ ...order, early_allowed: false });
  if (order.was_preorder && !schedule) return null;
  const start = Math.max(paidAt, schedule?.PREPARING ?? paidAt);
  const end =
    schedule && order.delivery_ends_at
      ? parseUTC(order.delivery_ends_at).getTime()
      : Infinity;
  const deadline = Math.min(start + KITCHEN_TIMEOUT_MS, end);
  if (!Number.isFinite(deadline)) return null;
  // Once notified, a later edit to the product's prep time cannot revoke the right to cancel.
  const overdue = order.kitchen_alert === "COOK_OVERDUE" || now >= deadline;
  const remind = now >= start + KITCHEN_REMINDER_MS;
  const alert = overdue
    ? order.kitchen_alert === "COOK_OVERDUE"
      ? null
      : "COOK_OVERDUE"
    : remind && !order.kitchen_alert
      ? "COOK_REMINDER"
      : null;
  return { start, deadline, overdue, alert };
}
