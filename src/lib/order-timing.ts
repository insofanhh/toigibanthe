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
