import { parseUTC, serviceDate, type Dish } from "./domain";
import {
  nextServiceDate,
  deliverySlotAvailable,
  shiftServiceDate,
  scheduleMode,
  type MenuOption,
} from "./preorder-domain";

export type CatalogDay = "all" | "today" | "tomorrow";

// All catalog readers use these checks BEFORE grouping and pagination.
// The caller supplies clock.now_at, k/m/sm/ms aliases and positional values.
export function catalogScope(
  day: CatalogDay,
  now: Date,
  preorderEnabled: boolean,
) {
  const today = serviceDate(now);
  const current = `((k.service_date=? OR (k.service_date=? AND ms.day_offset=1))
    AND ((sm.id IS NULL AND k.is_open=TRUE) OR (sm.state='published' AND
      (sm.opens_at<=clock.now_at OR (k.service_date=? AND sm.preorder_enabled=TRUE AND ?=TRUE)))))`;
  const future = `(k.service_date=? AND sm.state='published' AND sm.preorder_enabled=TRUE AND ?=TRUE)`;
  const values: unknown[] = [];
  if (day !== "tomorrow")
    values.push(today, shiftServiceDate(today, -1), today, preorderEnabled);
  if (day !== "today") values.push(nextServiceDate(now), preorderEnabled);
  return {
    sql:
      day === "today"
        ? current
        : day === "tomorrow"
          ? future
          : `(${current} OR ${future})`,
    values,
  };
}
// Compare in the database so blocking works even if the reminder worker is offline.
export const AVAILABLE_MENU_SQL = `NOT EXISTS (SELECT 1 FROM refund_followups rf WHERE rf.chef_id=p.chef_id AND rf.block_at<=UTC_TIMESTAMP(3))
  AND NOT EXISTS (SELECT 1 FROM product_deletions pd WHERE pd.product_id=p.id) AND m.enabled=TRUE AND m.stock>0 AND m.cutoff_at>clock.now_at
  AND (sm.id IS NULL OR (sm.cutoff_at>clock.now_at AND (
    sm.opens_at<=clock.now_at OR EXISTS (
    SELECT 1 FROM delivery_slots slot WHERE slot.schedule_id=sm.id AND slot.enabled=TRUE
    AND (CASE WHEN slot.capacity=0 THEN slot.ends_at ELSE slot.starts_at END)>clock.now_at AND (slot.capacity=0 OR slot.capacity>(
      SELECT COUNT(*) FROM order_delivery booked JOIN orders reserved ON reserved.id=booked.order_id
      WHERE booked.slot_id=slot.id AND reserved.status NOT IN ('CANCELLED','REJECTED','EXPIRED')
      AND (reserved.status<>'PLACED' OR reserved.expires_at>clock.now_at)
    ))
  ))))`;

/** Re-evaluate an open chooser at midnight, opening, cutoff and slot boundaries. */
export function menuOptionMode(
  option: MenuOption,
  now = new Date(),
): MenuOption["mode"] | null {
  const date = serviceDate(now);
  if (option.stock <= 0 || parseUTC(option.cutoffAt).getTime() <= now.getTime())
    return null;
  if (
    option.serviceDate !== date &&
    option.serviceDate !== nextServiceDate(now) &&
    !(
      option.meal === "late" &&
      option.serviceDate === shiftServiceDate(date, -1)
    )
  )
    return null;
  if (!option.scheduleId)
    return option.serviceDate === nextServiceDate(now) ? null : "REGULAR";
  const mode = scheduleMode(
    option.serviceDate,
    option.opensAt!,
    option.cutoffAt,
    option.mode === "PREORDER",
    now,
  );
  if (
    mode === "PREORDER" &&
    !option.slots.some((s) => deliverySlotAvailable(s, now.getTime()))
  )
    return null;
  return mode;
}

/** A currently selling meal can be added directly, without a delivery window. */
export function regularDish(
  dish: Dish,
  now = new Date(),
  preferredMenuId?: string,
): Dish | null {
  const options = dish.options || [
    {
      ...dish,
      serviceDate: dish.serviceDate || serviceDate(now),
      mode: dish.mode || "REGULAR",
      slots: dish.slots || [],
    },
  ];
  const option = options
    .filter((o) => menuOptionMode(o, now) === "REGULAR")
    .sort(
      (a, b) =>
        Number(b.menuId === preferredMenuId) -
          Number(a.menuId === preferredMenuId) ||
        parseUTC(a.cutoffAt).getTime() - parseUTC(b.cutoffAt).getTime() ||
        a.menuId.localeCompare(b.menuId),
    )[0];
  if (!option) return null;
  return {
    ...dish,
    ...option,
    scheduleId: option.scheduleId,
    opensAt: option.opensAt,
    mode: "REGULAR",
    options: undefined,
    slots: [],
    deliverySlotId: undefined,
    deliveryStartsAt: undefined,
    deliveryEndsAt: undefined,
    cancelBefore: undefined,
  };
}
export function catalogLabel(options: MenuOption[], today = serviceDate()) {
  const regular = options.some((o) => o.mode === "REGULAR");
  const dates = new Set(
    options.filter((o) => o.mode === "PREORDER").map((o) => o.serviceDate),
  );
  const preorder = dates.size > 0;
  const dayLabel =
    dates.size > 1
      ? "Hôm nay và ngày mai"
      : dates.has(today)
        ? "Hôm nay"
        : "Ngày mai";
  const preorderLabel =
    dates.size > 1 ? "Đặt trước" : "Đặt trước · " + dayLabel;
  return {
    regular,
    preorder,
    dayLabel,
    preorderLabel,
    label:
      regular && preorder
        ? "Đang bán · Có nhận đặt trước"
        : preorder
          ? preorderLabel
          : regular
            ? "Đang bán"
            : "Chưa mở bán",
    action: regular ? "Thêm vào giỏ" : preorder ? "Đặt trước" : "Xem lịch",
  };
}
