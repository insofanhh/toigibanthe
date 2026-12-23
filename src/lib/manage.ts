import { chefToppings, saveToppings } from "./topping-store";
import { ensureToppingSchema } from "./topping-schema";
import { ensureRefundSchema, refundHold } from "./refund-store";
import { ensureProductDeletionSchema } from "./product-deletion-schema";
import { assertProductNotDeleted, lockProductChef } from "./product-deletions";
import { nextServiceDate } from "./preorder-domain";
import {
  ensureDeliveryPricingSchema,
  chefDeliveryPricing,
} from "./delivery-pricing-store";
import { ensurePreorderSchema } from "./preorder-schema";
import {
  validateMenuDate,
  catalogChanged,
  preorderSettings,
} from "./preorders";
import { synchronizeAutomaticSlots } from "./automatic-delivery";
import { randomUUID } from "node:crypto";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import {
  type Actor,
  cutoffAt,
  parseUTC,
  serviceDate,
  CHEF_PROCESSING_ORDER_STATUSES,
} from "./domain";
import { AppError } from "./http";
import { notify } from "./notifications";
import {
  chefSchema,
  productSchema,
  bankSchema,
  menuBatchSchema,
} from "./validation";
import { listAdminPaymentExceptions } from "./payment-requests";
import { attachPaymentRequestSummaries } from "./payment-request-store";
import { analyticsLive } from "./analytics";
import {
  ensureChefApplicationAlertSchema,
  chefApplicationCreated,
} from "./admin-chef-application-alerts";
export async function ownedChef(user: Actor, db?: DB) {
  const c = (
    await rows<Record<string, unknown>>(
      "SELECT * FROM chefs WHERE user_id=?",
      [user.id],
      db,
    )
  )[0];
  if (!c) throw new AppError("Bạn chưa đăng ký bếp.", 404);
  return c;
}
export async function adminChefDetail(id: string) {
  await ensureProductDeletionSchema();
  const chef = (
    await rows<any>(
      "SELECT c.*,u.name owner_name,u.email,u.phone FROM chefs c JOIN users u ON u.id=c.user_id WHERE c.id=?",
      [id],
    )
  )[0];
  if (!chef) throw new AppError("Không tìm thấy bếp.", 404);
  const [assets, products, orders, stats] = await Promise.all([
    rows(
      'SELECT id,original_name,content_type,created_at FROM assets WHERE user_id=? AND kind="document" ORDER BY created_at DESC',
      [chef.user_id],
    ),
    rows(
      "SELECT p.*,(SELECT deleted_at FROM product_deletions d WHERE d.product_id=p.id) deleted_at FROM products p WHERE chef_id=? ORDER BY created_at DESC",
      [id],
    ),
    rows<{ id: string } & Record<string, unknown>>(
      "SELECT o.*,c.name chef_name FROM orders o JOIN chefs c ON c.id=o.chef_id WHERE o.chef_id=? ORDER BY o.created_at DESC LIMIT 50",
      [id],
    ),
    rows(
      'SELECT COUNT(*) orders_count,COALESCE(SUM(CASE WHEN status="COMPLETED" THEN total ELSE 0 END),0) revenue FROM orders WHERE chef_id=?',
      [id],
    ),
  ]);
  return {
    chef,
    assets,
    products,
    orders: await attachPaymentRequestSummaries(orders),
    stats: stats[0],
  };
}
export async function chefOverview(user: Actor, date = serviceDate()) {
  await ensureProductDeletionSchema();
  await ensureDeliveryPricingSchema();
  await ensurePreorderSchema();
  await ensureRefundSchema();
  validateMenuDate(date);
  const c = await ownedChef(user);
  const products = await rows(
    "SELECT p.* FROM products p WHERE chef_id=? AND NOT EXISTS (SELECT 1 FROM product_deletions pd WHERE pd.product_id=p.id) ORDER BY created_at DESC",
    [c.id],
  );
  // Use the same clock as catalogScope and validateOrderMenu, including scheduled openings.
  const now = sqlDate();
  const preorder = await preorderSettings();
  const sessions = await rows(
    `SELECT k.id,k.service_date,k.is_open manual_open,
      EXISTS(SELECT 1 FROM preorder_meals sm JOIN daily_menu dm ON dm.session_id=sm.session_id AND dm.meal_id=sm.meal_id
        JOIN products p ON p.id=dm.product_id WHERE sm.session_id=k.id AND sm.state='published' AND sm.preorder_enabled=TRUE AND ?=TRUE
        AND sm.opens_at>? AND sm.cutoff_at>? AND dm.enabled=TRUE AND dm.stock>0 AND p.active=TRUE) accepting_preorders,
      EXISTS(SELECT 1 FROM preorder_meals sm WHERE sm.session_id=k.id AND sm.state='published'
        AND sm.opens_at<=? AND sm.cutoff_at>?) scheduled_open,
      (SELECT MIN(sm.opens_at) FROM preorder_meals sm WHERE sm.session_id=k.id
        AND sm.state='published' AND sm.opens_at>?) next_open
      FROM kitchen_sessions k WHERE k.chef_id=? AND k.service_date=?`,
    [preorder.enabled, now, now, now, now, now, c.id, date],
  );
  const session = sessions[0];
  const menu = await rows(
    "SELECT m.*,p.name,p.price FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id JOIN products p ON p.id=m.product_id WHERE k.chef_id=? AND k.service_date=? AND NOT EXISTS (SELECT 1 FROM product_deletions pd WHERE pd.product_id=p.id)",
    [c.id, date],
  );
  await chefToppings(String(c.id), products, menu);
  const stats = (
    await rows(
      `SELECT COUNT(*) orders_count,COALESCE(SUM(CASE WHEN status="COMPLETED" THEN total ELSE 0 END),0) revenue,SUM(CASE WHEN status IN (${CHEF_PROCESSING_ORDER_STATUSES.map(() => "?").join(",")}) AND NOT EXISTS (SELECT 1 FROM order_delivery d WHERE d.order_id=orders.id AND d.service_date>?) THEN 1 ELSE 0 END) active_orders FROM orders WHERE chef_id=?`,
      [...CHEF_PROCESSING_ORDER_STATUSES, serviceDate(), c.id],
    )
  )[0];
  return {
    date,
    refundHold:await refundHold(String(c.id)),
    chef: { ...c, deliveryPricing: await chefDeliveryPricing(String(c.id)) },
    products,
    session: session
      ? {
          ...session,
          is_open: Number(
            Boolean(session.manual_open || session.scheduled_open),
          ),
        }
      : null,
    menu,
    stats,
    meals: (
      await rows<{
        id: string;
        cutoff_time: string;
        day_offset: number;
        schedule_cutoff: string | null;
      }>(
        "SELECT m.*,s.cutoff_at schedule_cutoff,s.state schedule_state,s.opens_at scheduled_open,s.preorder_enabled FROM meal_settings m LEFT JOIN kitchen_sessions k ON k.chef_id=? AND k.service_date=? LEFT JOIN preorder_meals s ON s.session_id=k.id AND s.meal_id=m.id ORDER BY m.sort_order",
        [c.id, date],
      )
    ).map((m) => ({
      ...m,
      cutoffAt: m.schedule_cutoff
        ? new Date(m.schedule_cutoff.replace(" ", "T") + "Z").toISOString()
        : cutoffAt(date, m.cutoff_time, m.day_offset).toISOString(),
      disabled:
        (m.schedule_cutoff
          ? new Date(m.schedule_cutoff.replace(" ", "T") + "Z").getTime()
          : cutoffAt(date, m.cutoff_time, m.day_offset).getTime()) <=
        Date.now(),
    })),
    campaign:
      (
        await rows(
          "SELECT id,name FROM campaigns WHERE active=TRUE AND starts_at<=? AND ends_at>?",
          [sqlDate(), sqlDate()],
        )
      )[0] || null,
    assets: await rows(
      'SELECT id,kind,original_name,created_at FROM assets WHERE user_id=? AND kind="document"',
      [user.id],
    ),
  };
}
export async function applyChef(user: Actor, input: unknown) {
  const data = chefSchema.parse(input);
  await ensureChefApplicationAlertSchema();
  return transaction(async (db) => {
    const old = (
      await rows<Record<string, unknown>>(
        "SELECT * FROM chefs WHERE user_id=? FOR UPDATE",
        [user.id],
        db,
      )
    )[0];
    if (old && !["rejected", "needs_changes"].includes(String(old.status)))
      throw new AppError("Bạn đã có hồ sơ bếp.");
    await exec("UPDATE users SET phone=? WHERE id=?",[data.phone,user.id],db);
    const id = old?.id || randomUUID();
    if (old)
      await exec(
        'UPDATE chefs SET name=?,bio=?,address=?,area=?,lat=?,lng=?,radius_km=?,status="pending",rejection_reason=NULL WHERE id=?',
        [
          data.name,
          data.bio,
          data.address,
          data.area,
          data.lat,
          data.lng,
          data.radiusKm,
          id,
        ],
        db,
      );
    else
      await exec(
        "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,radius_km,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          user.id,
          data.name,
          data.bio,
          data.address,
          data.area,
          data.lat,
          data.lng,
          data.radiusKm,
          sqlDate(),
        ],
        db,
      );
    await chefApplicationCreated(db, String(id), data.name);
    await audit(db, user, "chef.application", String(id), {
      resubmitted: !!old,
    });
    return { id };
  });
}
export async function saveProduct(user: Actor, input: unknown, id?: string) {
  await ensureProductDeletionSchema();
  await ensureToppingSchema();
  const data = productSchema.parse(input),
    c = await ownedChef(user);
  if (c.status !== "approved") throw new AppError("Bếp chưa được duyệt.", 403);
  const host = new URL(data.imageUrl).hostname;
  if (!(
    host === "images.unsplash.com" ||
    host.endsWith(".public.blob.vercel-storage.com")
  ))
    throw new AppError("Hãy chọn ảnh đã tải lên Vercel Blob.");
  const updating = !!id,
    productId = id || randomUUID();
  return transaction(async (db) => {
    await lockProductChef(user, db);
    if (updating) {
      const [owned] = await rows(
        "SELECT id FROM products WHERE id=? AND chef_id=? FOR UPDATE",
        [productId, c.id],
        db,
      );
      if (!owned) throw new AppError("Không tìm thấy món.", 404);
      await assertProductNotDeleted(productId, db);
      const result = await exec(
        "UPDATE products SET name=?,description=?,ingredients=?,price=?,image_url=?,prep_minutes=?,active=? WHERE id=? AND chef_id=?",
        [
          data.name,
          data.description,
          data.ingredients,
          data.price,
          data.imageUrl,
          data.prepMinutes,
          data.active,
          productId,
          c.id,
        ],
        db,
      );
      if (!result.affectedRows) throw new AppError("Không tìm thấy món.", 404);
    } else {
      await exec(
        "INSERT INTO products (id,chef_id,name,description,ingredients,price,image_url,prep_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [
          productId,
          c.id,
          data.name,
          data.description,
          data.ingredients,
          data.price,
          data.imageUrl,
          data.prepMinutes,
          data.active,
          sqlDate(),
        ],
        db,
      );
    }
    if (data.toppings)
      await saveToppings(db, productId, data.toppings, data.toppingVersion);
    await audit(
      db,
      user,
      updating ? "product.updated" : "product.created",
      productId,
      { name: data.name, price: data.price, active: data.active },
    );
    await analyticsLive(db, productId);
    await catalogChanged(db);
    return { id: productId };
  });
}
export async function saveBank(user: Actor, input: unknown) {
  const data = bankSchema.parse(input),
    c = await ownedChef(user);
  await transaction(async (db) => {
    await exec(
      "UPDATE chefs SET bank_bin=?,bank_name=?,account_no=?,account_name=? WHERE id=?",
      [data.bankBin, data.bankName, data.accountNo, data.accountName, c.id],
      db,
    );
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "bank.updated",
        c.id,
        JSON.stringify({
          bankBin: data.bankBin,
          maskedAccount: data.accountNo.slice(-4),
        }),
        sqlDate(),
      ],
      db,
    );
  });
  return { ok: true };
}
export async function setKitchen(user: Actor, isOpen: boolean) {
  await ensurePreorderSchema();
  const c = await ownedChef(user);
  if (c.status !== "approved") throw new AppError("Bếp chưa được duyệt.", 403);
  await ensureRefundSchema();
  if (isOpen && await refundHold(String(c.id))) throw new AppError("Bếp tạm ngừng nhận đơn mới do quá hạn hoàn tiền.",409);
  if (isOpen && (!c.account_no || !c.bank_bin || !c.account_name))
    throw new AppError("Hãy cấu hình tài khoản ngân hàng trước khi mở bếp.");
  await transaction(async (db) => {
    await rows("SELECT id FROM chefs WHERE id=? FOR UPDATE", [c.id], db);
    const [previous] = await rows<{ is_open: number }>(
      "SELECT is_open FROM kitchen_sessions WHERE chef_id=? AND service_date=? FOR UPDATE",
      [c.id, serviceDate()],
      db,
    );
    await exec(
      "INSERT INTO kitchen_sessions VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE is_open=VALUES(is_open)",
      [randomUUID(), c.id, serviceDate(), isOpen, sqlDate()],
      db,
    );
    await exec(
      "UPDATE preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id SET s.state=? WHERE k.chef_id=? AND k.service_date=? AND s.state=?",
      [
        isOpen ? "published" : "paused",
        c.id,
        serviceDate(),
        isOpen ? "paused" : "published",
      ],
      db,
    );
    await catalogChanged(db);
    if (Boolean(previous?.is_open) !== isOpen) {
      await audit(db, user, "kitchen.toggle", String(c.id), {
        isOpen,
        serviceDate: serviceDate(),
      });
      await analyticsLive(db, String(c.id));
    }
  });
  return { ok: true };
}
export async function saveMenu(
  user: Actor,
  input: {
    productId: string;
    mealId: string;
    stock: number;
    salePrice: number | null;
    enabled: boolean;
    date?: string;
  },
) {
  const { date, productId, ...meal } = input;
  return saveMenus(user, { date, productId, meals: [meal] });
}
export async function saveMenus(user: Actor, input: unknown) {
  await ensureProductDeletionSchema();
  const data = menuBatchSchema.parse(input);
  await ensurePreorderSchema();
  const date = data.date || serviceDate();
  validateMenuDate(date);
  if (data.allowPreorderTomorrow && date !== serviceDate())
    throw new AppError("Chỉ bật đặt trước ngày mai khi thêm món cho hôm nay.");
  const c = await ownedChef(user);
  if (c.status !== "approved") throw new AppError("Bếp chưa được duyệt.", 403);
  return transaction(async (db) => {
    await lockProductChef(user, db);
    const p = (
      await rows<{ price: number; active: number }>(
        "SELECT price,active FROM products WHERE id=? AND chef_id=? FOR UPDATE",
        [data.productId, c.id],
        db,
      )
    )[0];
    if (!p) throw new AppError("Món không hợp lệ.");
    await assertProductNotDeleted(data.productId, db);
    if (!p.active) throw new AppError("Món không hợp lệ.");
    const settings = await preorderSettings(db);
    for (const item of [...data.meals].sort((a, b) =>
      a.mealId.localeCompare(b.mealId),
    )) {
      const m = (
        await rows<{ cutoff_time: string; day_offset: number }>(
          "SELECT * FROM meal_settings WHERE id=?",
          [item.mealId],
          db,
        )
      )[0];
      if (!m) throw new AppError("Bữa không hợp lệ.");
      const [schedule] = await rows<{ cutoff_at: string }>(
        "SELECT s.cutoff_at FROM preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id WHERE k.chef_id=? AND k.service_date=? AND s.meal_id=?",
        [c.id, date, item.mealId],
        db,
      );
      const deadline = schedule
        ? new Date(schedule.cutoff_at.replace(" ", "T") + "Z")
        : cutoffAt(date, m.cutoff_time, m.day_offset);
      if (deadline.getTime() <= Date.now())
        throw new AppError("Bữa đã hết giờ nhận.");
      if (item.salePrice && item.salePrice >= p.price)
        throw new AppError("Giá sale phải nhỏ hơn giá gốc.");
      const campaign = (
        await rows<{ id: string }>(
          "SELECT id FROM campaigns WHERE active=TRUE AND starts_at<=? AND ends_at>? LIMIT 1",
          [sqlDate(), sqlDate()],
          db,
        )
      )[0];
      if (item.salePrice && !campaign)
        throw new AppError("Hiện chưa có sự kiện sale.");
      await exec(
        "INSERT INTO kitchen_sessions VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE chef_id=VALUES(chef_id)",
        [randomUUID(), c.id, date, false, sqlDate()],
        db,
      );
      const k = (
        await rows<{ id: string }>(
          "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
          [c.id, date],
          db,
        )
      )[0];
      // An open kitchen must not make an unpublished future meal available for immediate delivery.
      if (!schedule && date === serviceDate()) {
        const template = settings.openings.find(
          (o) => o.mealId === item.mealId,
        );
        if (template) {
          const opens = cutoffAt(date, template.time, template.dayOffset);
          if (opens.getTime() > Date.now()) {
            await exec(
              "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,?,'draft',TRUE,?,?,?)",
              [
                randomUUID(),
                k.id,
                item.mealId,
                sqlDate(opens),
                sqlDate(deadline),
                sqlDate(
                  new Date(opens.getTime() - settings.cancelMinutes * 60000),
                ),
              ],
              db,
            );
          }
        }
      }
      await exec(
        "INSERT INTO daily_menu VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE stock=VALUES(stock),sale_price=VALUES(sale_price),campaign_id=VALUES(campaign_id),enabled=VALUES(enabled),cutoff_at=VALUES(cutoff_at)",
        [
          randomUUID(),
          k.id,
          data.productId,
          item.mealId,
          sqlDate(deadline),
          item.stock,
          item.salePrice,
          item.salePrice ? campaign?.id : null,
          item.enabled,
        ],
        db,
      );
      await audit(db, user, "menu.saved", String(c.id), {
        ...item,
        productId: data.productId,
        serviceDate: date,
      });
    }
    if (data.allowPreorderTomorrow) {
      const [bank] = await rows<any>(
        "SELECT * FROM chefs WHERE id=?",
        [c.id],
        db,
      );
      if (!bank.bank_bin || !bank.account_no || !bank.account_name)
        throw new AppError("Cấu hình ngân hàng trước khi nhận đặt trước.");
      if (!settings.enabled)
        throw new AppError("Hệ thống đang tắt nhận đặt trước.");
      const meals = data.meals
        .filter((m) => m.enabled && m.stock > 0)
        .sort((a, b) => a.mealId.localeCompare(b.mealId));
      if (!meals.length)
        throw new AppError(
          "Chọn ít nhất một bữa đang nhận và còn suất để đặt trước.",
        );
      const copyNow = new Date();
      if (date !== serviceDate(copyNow))
        throw new AppError(
          "Ngày đã thay đổi. Hãy mở lại thực đơn trước khi bật đặt trước.",
        );
      const tomorrow = nextServiceDate(copyNow);
      await exec(
        "INSERT INTO kitchen_sessions VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE chef_id=VALUES(chef_id)",
        [randomUUID(), c.id, tomorrow, false, sqlDate()],
        db,
      );
      const [session] = await rows<{ id: string }>(
        "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=? FOR UPDATE",
        [c.id, tomorrow],
        db,
      );
      for (const meal of meals) {
        const template = settings.openings.find(
          (m) => m.mealId === meal.mealId,
        )!;
        const [old] = await rows<any>(
          "SELECT * FROM preorder_meals WHERE session_id=? AND meal_id=? FOR UPDATE",
          [session.id, meal.mealId],
          db,
        );
        const opens = old
          ? parseUTC(old.opens_at)
          : cutoffAt(tomorrow, template.time, template.dayOffset);
        const cutoff = old
          ? parseUTC(old.cutoff_at)
          : cutoffAt(tomorrow, template.cutoff, template.cutoffOffset);
        if (opens >= cutoff || cutoff.getTime() <= Date.now())
          throw new AppError("Khung giờ nhận đặt trước không hợp lệ.");
        const scheduleId = old?.id || randomUUID();
        await synchronizeAutomaticSlots(
          {
            id: scheduleId,
            opens_at: sqlDate(opens),
            cutoff_at: sqlDate(cutoff),
          },
          db,
        );
        await exec(
          "INSERT INTO preorder_meals (id,session_id,meal_id,state,preorder_enabled,opens_at,cutoff_at,cancel_before) VALUES (?,?,?,'published',TRUE,?,?,?) ON DUPLICATE KEY UPDATE state='published',preorder_enabled=TRUE",
          [
            scheduleId,
            session.id,
            meal.mealId,
            sqlDate(opens),
            sqlDate(cutoff),
            sqlDate(new Date(opens.getTime() - settings.cancelMinutes * 60000)),
          ],
          db,
        );
        // An existing tomorrow menu may already have reservations. Never reset its stock or price.
        await exec(
          "INSERT IGNORE INTO daily_menu SELECT ?,?,m.product_id,m.meal_id,?,m.stock,m.sale_price,m.campaign_id,m.enabled FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id WHERE k.chef_id=? AND k.service_date=? AND m.product_id=? AND m.meal_id=?",
          [
            randomUUID(),
            session.id,
            sqlDate(cutoff),
            c.id,
            date,
            data.productId,
            meal.mealId,
          ],
          db,
        );
        await exec(
          "UPDATE daily_menu SET cutoff_at=? WHERE session_id=? AND meal_id=?",
          [sqlDate(cutoff), session.id, meal.mealId],
          db,
        );
      }
      await audit(db, user, "menu.allow-preorder-tomorrow", String(c.id), {
        productId: data.productId,
        serviceDate: tomorrow,
        meals: meals.map((m) => m.mealId),
      });
    }
    await catalogChanged(db);
    await analyticsLive(db, String(c.id));
    return { ok: true };
  });
}
export async function audit(
  db: DB,
  user: Actor,
  action: string,
  entity: string | null,
  detail: unknown = {},
) {
  await exec(
    "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
    [randomUUID(), user.id, action, entity, JSON.stringify(detail), sqlDate()],
    db,
  );
}
export async function adminOverview() {
  return {
    stats: (
      await rows(
        'SELECT COUNT(*) total_orders,COALESCE(SUM(CASE WHEN status="COMPLETED" THEN total ELSE 0 END),0) revenue,SUM(CASE WHEN status="PLACED" THEN 1 ELSE 0 END) pending_orders FROM orders',
      )
    )[0],
    users: await rows(
      "SELECT id,name,email,phone,role,active,created_at FROM users ORDER BY created_at DESC LIMIT 100",
    ),
    chefs: await rows(
      "SELECT c.*,u.name owner_name,u.email FROM chefs c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC",
    ),
    products: await rows(
      "SELECT p.*,c.name chef_name FROM products p JOIN chefs c ON c.id=p.chef_id ORDER BY p.created_at DESC LIMIT 100",
    ),
    meals: await rows("SELECT * FROM meal_settings ORDER BY sort_order"),
    campaigns: await rows("SELECT * FROM campaigns ORDER BY created_at DESC"),
    banners: await rows("SELECT * FROM banners ORDER BY sort_order"),
    vouchers: await rows(
      "SELECT v.*,c.name chef_name FROM vouchers v JOIN chefs c ON c.id=v.chef_id",
    ),
    exceptions: await listAdminPaymentExceptions(),
    delivery: (
      await rows('SELECT value FROM platform_settings WHERE id="delivery"')
    )[0]?.value,
  };
}

export async function copyTomorrowMenu(user: Actor) {
  await ensureProductDeletionSchema();
  await ensurePreorderSchema();
  const c = await ownedChef(user);
  if (c.status !== "approved") throw new AppError("Bếp chưa được duyệt.", 403);
  return transaction(async (db) => {
    await lockProductChef(user, db);
    const source = await rows<any>(
      "SELECT m.* FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id JOIN products p ON p.id=m.product_id WHERE k.chef_id=? AND k.service_date=? AND p.active=TRUE AND NOT EXISTS (SELECT 1 FROM product_deletions pd WHERE pd.product_id=p.id) ORDER BY m.id FOR UPDATE",
      [c.id, serviceDate()],
      db,
    );
    if (!source.length) throw new AppError("Hôm nay chưa có món để sao chép.");
    await exec(
      "INSERT INTO kitchen_sessions VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE chef_id=VALUES(chef_id)",
      [randomUUID(), c.id, nextServiceDate(), false, sqlDate()],
      db,
    );
    const [session] = await rows<any>(
      "SELECT id FROM kitchen_sessions WHERE chef_id=? AND service_date=?",
      [c.id, nextServiceDate()],
      db,
    );
    if (
      (
        await rows(
          "SELECT id FROM preorder_meals WHERE session_id=? AND state<>'draft' LIMIT 1",
          [session.id],
          db,
        )
      ).length
    )
      throw new AppError(
        "Ngày mai đã có bữa được đăng. Hãy thêm món trực tiếp để không thay đổi thực đơn đang nhận đơn bằng thao tác sao chép.",
      );
    for (const item of source) {
      const [meal] = await rows<any>(
        "SELECT * FROM meal_settings WHERE id=?",
        [item.meal_id],
        db,
      );
      // Existing tomorrow menus and their reserved stock are never overwritten.
      await exec(
        "INSERT IGNORE INTO daily_menu VALUES (?,?,?,?,?,?,?,?,?)",
        [
          randomUUID(),
          session.id,
          item.product_id,
          item.meal_id,
          sqlDate(
            cutoffAt(nextServiceDate(), meal.cutoff_time, meal.day_offset),
          ),
          item.stock,
          null,
          null,
          true,
        ],
        db,
      );
    }
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "menu.copy-tomorrow",
        String(c.id),
        JSON.stringify({ count: source.length }),
        sqlDate(),
      ],
      db,
    );
    return { ok: true };
  });
}
