import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import { AppError } from "./http";
import { cutoffAt, serviceDate, parseUTC, type Actor } from "./domain";
import { ensurePreorderSchema } from "./preorder-schema";
import {
  DEFAULT_OPENING,
  nextServiceDate,
  shiftServiceDate,
  scheduleMode,
  type DeliverySelection,
  type DeliverySlot,
} from "./preorder-domain";
import { notify } from "./notifications";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const settingsSchema = z.object({
  enabled: z.boolean(),
  cancelMinutes: z.number().int().min(0).max(1440),
  reminderMinutes: z.number().int().min(0).max(1440),
  openings: z
    .array(
      z.object({
        mealId: z.enum(["breakfast", "lunch", "dinner", "late"]),
        time: clock,
        dayOffset: z.number().int().min(0).max(1),
      }),
    )
    .length(4)
    .refine((v) => new Set(v.map((m) => m.mealId)).size === 4),
});
export async function preorderSettings(db?: DB) {
  await ensurePreorderSchema();
  const [setting] = await rows<{ value: any }>(
    "SELECT value FROM platform_settings WHERE id='preorders'",
    [],
    db,
  );
  const value =
    typeof setting?.value === "string"
      ? JSON.parse(setting.value)
      : setting?.value;
  const openings = await rows<{
    id: string;
    name: string;
    cutoff_time: string;
    day_offset: number;
    opens_time: string | null;
    opens_day_offset: number | null;
  }>(
    "SELECT m.*,o.opens_time,o.opens_day_offset FROM meal_settings m LEFT JOIN meal_opening_settings o ON o.meal_id=m.id ORDER BY m.sort_order",
    [],
    db,
  );
  return {
    enabled: value?.enabled !== false,
    cancelMinutes: Number(value?.cancelMinutes ?? 30),
    reminderMinutes: Number(value?.reminderMinutes ?? 30),
    openings: openings.map((m) => ({
      mealId: m.id,
      name: m.name,
      time: m.opens_time || DEFAULT_OPENING[m.id] || "00:00",
      dayOffset: Number(m.opens_day_offset || 0),
      cutoff: m.cutoff_time,
      cutoffOffset: m.day_offset,
    })),
  };
}
export async function catalogChanged(db: DB) {
  await exec(
    "INSERT INTO realtime_outbox VALUES (?,?,?,?,NULL)",
    [randomUUID(), "*", JSON.stringify({ type: "catalog-changed" }), sqlDate()],
    db,
  );
}
export async function savePreorderSettings(user: Actor, input: unknown) {
  const b = settingsSchema.parse(input);
  await ensurePreorderSchema();
  return transaction(async (db) => {
    const meals = await rows<{
      id: string;
      cutoff_time: string;
      day_offset: number;
    }>("SELECT * FROM meal_settings ORDER BY id FOR UPDATE", [], db);
    for (const opening of [...b.openings].sort((a, b) =>
      a.mealId.localeCompare(b.mealId),
    )) {
      const meal = meals.find((m) => m.id === opening.mealId);
      if (
        !meal ||
        cutoffAt(serviceDate(), opening.time, opening.dayOffset) >=
          cutoffAt(serviceDate(), meal.cutoff_time, meal.day_offset)
      )
        throw new AppError(
          "Giờ bắt đầu bán phải trước giờ hết nhận của từng bữa.",
        );
      await exec(
        "INSERT INTO meal_opening_settings VALUES (?,?,?) ON DUPLICATE KEY UPDATE opens_time=VALUES(opens_time),opens_day_offset=VALUES(opens_day_offset)",
        [opening.mealId, opening.time, opening.dayOffset],
        db,
      );
    }
    await exec(
      "INSERT INTO platform_settings VALUES ('preorders',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
      [
        JSON.stringify({
          enabled: b.enabled,
          cancelMinutes: b.cancelMinutes,
          reminderMinutes: b.reminderMinutes,
        }),
      ],
      db,
    );
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "preorders.settings",
        null,
        JSON.stringify(b),
        sqlDate(),
      ],
      db,
    );
    await catalogChanged(db);
    return { ok: true };
  });
}
export function validateMenuDate(date: string) {
  if (date !== serviceDate() && date !== nextServiceDate())
    throw new AppError("Chỉ được tạo thực đơn hôm nay hoặc ngày mai.");
}
export async function deliverySlots(
  scheduleIds: string[],
  db?: DB,
): Promise<Record<string, DeliverySlot[]>> {
  if (!scheduleIds.length) return {};
  const values = await rows<any>(
    `SELECT s.*,(SELECT COUNT(*) FROM order_delivery d JOIN orders o ON o.id=d.order_id
      WHERE d.slot_id=s.id AND o.status NOT IN ('CANCELLED','REJECTED','EXPIRED')
      AND (o.status<>'PLACED' OR o.expires_at>UTC_TIMESTAMP(3))) reserved
      FROM delivery_slots s WHERE s.schedule_id IN (?) ORDER BY s.starts_at,s.id`,
    [scheduleIds],
    db,
  );
  const result: Record<string, DeliverySlot[]> = {};
  for (const s of values)
    (result[s.schedule_id] ||= []).push({
      id: s.id,
      startsAt: parseUTC(s.starts_at).toISOString(),
      endsAt: parseUTC(s.ends_at).toISOString(),
      capacity: Number(s.capacity),
      remaining: Math.max(0, s.capacity - s.reserved),
      enabled: Boolean(s.enabled),
    });
  return result;
}
export async function chefSchedules(user: Actor, date: string) {
  validateMenuDate(date);
  await ensurePreorderSchema();
  const [chef] = await rows<any>("SELECT id FROM chefs WHERE user_id=?", [
    user.id,
  ]);
  if (!chef) throw new AppError("Bạn chưa có bếp.", 404);
  const schedules = await rows<any>(
    "SELECT s.* FROM preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id WHERE k.chef_id=? AND k.service_date=?",
    [chef.id, date],
  );
  const slots = await deliverySlots(schedules.map((s) => s.id));
  return {
    date,
    settings: await preorderSettings(),
    schedules: schedules.map((s) => ({ ...s, slots: slots[s.id] || [] })),
    summary: await rows<any>(
      `SELECT o.meal_id,i.name,SUM(i.quantity) quantity,COUNT(DISTINCT o.id) orders_count
       FROM order_delivery d JOIN orders o ON o.id=d.order_id JOIN order_items i ON i.order_id=o.id
       WHERE o.chef_id=? AND d.service_date=? AND o.status NOT IN ('CANCELLED','REJECTED','EXPIRED')
       AND o.payment_status IN ('PAID_AUTO','PAID_MANUAL') GROUP BY o.meal_id,i.product_id,i.name`,
      [chef.id, date],
    ),
  };
}
const scheduleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealId: z.enum(["breakfast", "lunch", "dinner", "late"]),
  state: z.enum(["draft", "published", "paused"]),
  preorderEnabled: z.boolean(),
  slots: z
    .array(
      z.object({
        id: z.string().max(36).optional(),
        start: clock,
        end: clock,
        capacity: z.number().int().min(1).max(1000),
        enabled: z.boolean(),
      }),
    )
    .min(1)
    .max(24),
});
export async function saveChefSchedule(user: Actor, input: unknown) {
  const b = scheduleSchema.parse(input);
  validateMenuDate(b.date);
  await ensurePreorderSchema();
  return transaction(async (db) => {
    const [chef] = await rows<any>(
      "SELECT c.*,u.active owner_active FROM chefs c JOIN users u ON u.id=c.user_id WHERE c.user_id=? FOR UPDATE",
      [user.id],
      db,
    );
    if (!chef || chef.status !== "approved" || !chef.owner_active)
      throw new AppError("Bếp chưa hoạt động.", 403);
    if (
      b.state === "published" &&
      (!chef.bank_bin || !chef.account_no || !chef.account_name)
    )
      throw new AppError("Cấu hình ngân hàng trước khi đăng thực đơn.");
    const settings = await preorderSettings(db);
    if (
      b.date === nextServiceDate() &&
      b.state === "published" &&
      !settings.enabled
    )
      throw new AppError("Hệ thống đang tắt nhận đặt trước.");
    const template = settings.openings.find((m) => m.mealId === b.mealId)!;
    await exec(
      "INSERT INTO kitchen_sessions VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE chef_id=VALUES(chef_id)",
      [randomUUID(), chef.id, b.date, false, sqlDate()],
      db,
    );
    const [session] = await rows<any>(
      "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=? FOR UPDATE",
      [chef.id, b.date],
      db,
    );
    const [old] = await rows<any>(
      "SELECT * FROM preorder_meals WHERE session_id=? AND meal_id=? FOR UPDATE",
      [session.id, b.mealId],
      db,
    );
    const opens = old
      ? parseUTC(old.opens_at)
      : cutoffAt(b.date, template.time, template.dayOffset);
    const cutoff = old
      ? parseUTC(old.cutoff_at)
      : cutoffAt(b.date, template.cutoff, template.cutoffOffset);
    if (opens >= cutoff || cutoff.getTime() <= Date.now())
      throw new AppError("Khung giờ bán của bữa không hợp lệ hoặc đã hết giờ.");
    const scheduleId = old?.id || randomUUID();
    const previous = old
      ? await rows<any>(
          "SELECT * FROM delivery_slots WHERE schedule_id=? ORDER BY id FOR UPDATE",
          [scheduleId],
          db,
        )
      : [];
    if (
      new Set(b.slots.filter((s) => s.id).map((s) => s.id)).size !==
      b.slots.filter((s) => s.id).length
    )
      throw new AppError("Khung giao bị lặp.");
    const actualOpeningTime = opens.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
    });
    const actualOpeningOffset = serviceDate(opens) === b.date ? 0 : 1;
    const intervals: { start: number; end: number }[] = [];
    for (const s of b.slots) {
      const start = cutoffAt(
        b.date,
        s.start,
        s.start < actualOpeningTime
          ? actualOpeningOffset + 1
          : actualOpeningOffset,
      );
      const end = cutoffAt(
        b.date,
        s.end,
        (s.start < actualOpeningTime
          ? actualOpeningOffset + 1
          : actualOpeningOffset) + (s.end < s.start ? 1 : 0),
      );
      if (
        start < opens ||
        end <= start ||
        end.getTime() - start.getTime() > 120 * 60000 ||
        end.getTime() > cutoff.getTime() + 180 * 60000
      )
        throw new AppError(
          "Khung giao phải sau giờ mở bán, dài tối đa 2 giờ và kết thúc trong 3 giờ sau giờ hết nhận.",
        );
      if (
        intervals.some(
          (i) => start.getTime() < i.end && end.getTime() > i.start,
        )
      )
        throw new AppError(
          "Các khung giao của cùng bữa không được chồng nhau.",
        );
      intervals.push({ start: start.getTime(), end: end.getTime() });
      const existing = previous.find((p) => p.id === s.id);
      if (s.id && !existing)
        throw new AppError("Khung giao không thuộc bữa này.");
      if (existing) {
        const [usage] = await rows<{ count: number }>(
          "SELECT COUNT(*) count FROM order_delivery d JOIN orders o ON o.id=d.order_id WHERE d.slot_id=? AND o.status NOT IN ('CANCELLED','REJECTED','EXPIRED')",
          [s.id],
          db,
        );
        if (usage.count > s.capacity)
          throw new AppError(
            "Không thể giảm sức chứa dưới số đơn đang giữ chỗ.",
          );
        if (
          usage.count &&
          (parseUTC(existing.starts_at).getTime() !== start.getTime() ||
            parseUTC(existing.ends_at).getTime() !== end.getTime())
        )
          throw new AppError(
            "Khung đã có đơn không được đổi giờ. Hãy thêm khung mới.",
          );
      }
      await exec(
        "INSERT INTO delivery_slots VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE capacity=VALUES(capacity),enabled=VALUES(enabled),starts_at=VALUES(starts_at),ends_at=VALUES(ends_at)",
        [
          s.id || randomUUID(),
          scheduleId,
          sqlDate(start),
          sqlDate(end),
          s.capacity,
          s.enabled,
        ],
        db,
      );
    }
    for (const removed of previous.filter(
      (p) => !b.slots.some((s) => s.id === p.id),
    ))
      await exec(
        "UPDATE delivery_slots SET enabled=FALSE WHERE id=?",
        [removed.id],
        db,
      );
    if (b.state === "published") {
      if (!b.slots.some((s) => s.enabled))
        throw new AppError("Bật ít nhất một khung giao trước khi đăng.");
      if (
        !(
          await rows(
            "SELECT id FROM daily_menu WHERE session_id=? AND meal_id=? AND enabled=TRUE AND stock>0 LIMIT 1",
            [session.id, b.mealId],
            db,
          )
        ).length
      )
        throw new AppError("Thêm ít nhất một món còn suất trước khi đăng bữa.");
    }
    await exec(
      "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE state=VALUES(state),preorder_enabled=VALUES(preorder_enabled)",
      [
        scheduleId,
        session.id,
        b.mealId,
        b.state,
        b.preorderEnabled,
        sqlDate(opens),
        sqlDate(cutoff),
        sqlDate(new Date(opens.getTime() - settings.cancelMinutes * 60000)),
      ],
      db,
    );
    await exec(
      "UPDATE daily_menu SET cutoff_at=? WHERE session_id=? AND meal_id=?",
      [sqlDate(cutoff), session.id, b.mealId],
      db,
    );
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "menu.schedule",
        scheduleId,
        JSON.stringify(b),
        sqlDate(),
      ],
      db,
    );
    await catalogChanged(db);
    return { ok: true };
  });
}

export async function validateOrderMenu(
  m: any,
  selection: DeliverySelection,
  db: DB,
  lock = false,
) {
  const now = new Date();
  const [schedule] = await rows<any>(
    "SELECT * FROM preorder_meals WHERE session_id=? AND meal_id=?" +
      (lock ? " FOR UPDATE" : ""),
    [m.session_id, m.meal_id],
    db,
  );
  const date = String(m.service_date);
  if (selection.serviceDate && selection.serviceDate !== date)
    throw new AppError("Ngày phục vụ đã thay đổi. Hãy chọn lại món.", 409);
  if (!schedule) {
    if (
      selection.deliverySlotId ||
      selection.expectedPreorder ||
      !m.is_open ||
      !(
        date === serviceDate(now) ||
        (date === shiftServiceDate(serviceDate(now), -1) &&
          m.meal_id === "late")
      )
    )
      throw new AppError("Món chưa mở bán hoặc không thuộc thực đơn hôm nay.");
    return null;
  }
  const settings = await preorderSettings(db);
  const mode = scheduleMode(
    date,
    schedule.opens_at,
    schedule.cutoff_at,
    Boolean(schedule.preorder_enabled) && settings.enabled,
    now,
  );
  if (selection.expectedPreorder && mode !== "PREORDER")
    throw new AppError(
      "Ngày phục vụ đã chuyển sang hôm nay. Vui lòng chọn lại lịch trước khi đặt.",
      409,
    );
  if (schedule.state !== "published" || !mode || mode === "WAITING")
    throw new AppError("Bữa chưa mở bán, đã hết giờ hoặc đang tạm ngừng nhận.");
  if (selection.expectedPreorder === false && mode === "PREORDER")
    throw new AppError("Vui lòng xác nhận đây là đơn đặt trước cho ngày mai.");
  if (!selection.deliverySlotId)
    throw new AppError("Chọn khung giờ giao trước khi đặt.");
  const [slot] = await rows<any>(
    "SELECT * FROM delivery_slots WHERE id=? AND schedule_id=?" +
      (lock ? " FOR UPDATE" : ""),
    [selection.deliverySlotId, schedule.id],
    db,
  );
  if (!slot?.enabled || parseUTC(slot.starts_at).getTime() <= now.getTime())
    throw new AppError("Khung giao đã ngừng nhận. Hãy chọn khung khác.");
  const [usage] = await rows<{ count: number }>(
    "SELECT COUNT(*) count FROM order_delivery d JOIN orders o ON o.id=d.order_id WHERE d.slot_id=? AND o.status NOT IN ('CANCELLED','REJECTED','EXPIRED') AND (o.status<>'PLACED' OR o.expires_at>?)",
    [slot.id, sqlDate(now)],
    db,
  );
  if (usage.count >= slot.capacity)
    throw new AppError("Khung giao đã đủ đơn. Hãy chọn khung khác.");
  return {
    scheduleId: schedule.id as string,
    slotId: slot.id as string,
    serviceDate: date,
    wasPreorder: mode === "PREORDER",
    opensAt: schedule.opens_at as string,
    startsAt: slot.starts_at as string,
    endsAt: slot.ends_at as string,
    cancelBefore: schedule.cancel_before as string,
  };
}
export async function processPreorderReminders() {
  await ensurePreorderSchema();
  const settings = await preorderSettings();
  const due = await rows<{ id: string }>(
    "SELECT id FROM preorder_meals WHERE reminded_at IS NULL AND state='published' AND opens_at<=? AND cutoff_at>? LIMIT 30",
    [
      sqlDate(new Date(Date.now() + settings.reminderMinutes * 60000)),
      sqlDate(),
    ],
  );
  for (const row of due)
    await transaction(async (db) => {
      const [schedule] = await rows<any>(
        "SELECT s.*,k.chef_id,k.service_date,c.user_id FROM preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id JOIN chefs c ON c.id=k.chef_id WHERE s.id=? FOR UPDATE",
        [row.id],
        db,
      );
      if (!schedule || schedule.reminded_at) return;
      const [orders] = await rows<any>(
        "SELECT COUNT(*) count FROM order_delivery d JOIN orders o ON o.id=d.order_id WHERE d.schedule_id=? AND o.status IN ('PAID','ACCEPTED')",
        [row.id],
        db,
      );
      if (orders.count)
        await notify(
          db,
          schedule.user_id,
          "order",
          "Sắp đến giờ phục vụ đơn đặt trước",
          `Bạn có ${orders.count} đơn cần xử lý cho ngày ${schedule.service_date}. Kiểm tra thực đơn và khung giao đã nhận.`,
          "/chef?tab=orders&filter=preorder",
        );
      await exec(
        "UPDATE preorder_meals SET reminded_at=? WHERE id=?",
        [sqlDate(), row.id],
        db,
      );
    });
  return due.length;
}

export async function adminPreorderOverview() {
  await ensurePreorderSchema();
  const [totals] =
    await rows<any>(`SELECT COUNT(*) orders_count,COALESCE(SUM(i.quantity),0) quantity,
    COALESCE(SUM(CASE WHEN o.payment_status IN ('PAID_AUTO','PAID_MANUAL') THEN o.total ELSE 0 END),0) paid_value,
    COALESCE(SUM(d.ends_at<UTC_TIMESTAMP(3) AND o.status NOT IN ('DELIVERED','COMPLETED')),0) overdue
    FROM order_delivery d JOIN orders o ON o.id=d.order_id
    LEFT JOIN (SELECT order_id,SUM(quantity) quantity FROM order_items GROUP BY order_id) i ON i.order_id=o.id
    WHERE o.status NOT IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED')`);
  const days = await rows<any>(
    `SELECT d.service_date,o.chef_id,c.name chef_name,COUNT(*) orders_count,
    SUM(CASE WHEN o.status NOT IN ('CANCELLED','REJECTED','EXPIRED') THEN COALESCE(i.quantity,0) ELSE 0 END) quantity,
    SUM(CASE WHEN o.payment_status IN ('PAID_AUTO','PAID_MANUAL') AND o.status NOT IN ('CANCELLED','REJECTED','EXPIRED') THEN o.total ELSE 0 END) paid_value,
    SUM(o.status IN ('CANCELLED','REJECTED','EXPIRED')) cancelled
    FROM order_delivery d JOIN orders o ON o.id=d.order_id JOIN chefs c ON c.id=o.chef_id
    LEFT JOIN (SELECT order_id,SUM(quantity) quantity FROM order_items GROUP BY order_id) i ON i.order_id=o.id
    WHERE d.service_date>=? GROUP BY d.service_date,o.chef_id,c.name ORDER BY d.service_date,c.name LIMIT 100`,
    [shiftServiceDate(serviceDate(), -7)],
  );
  return { totals, days };
}
