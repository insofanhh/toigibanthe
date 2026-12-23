import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { exec, rows, transaction, sqlDate, type DB } from "./db";
import { AppError } from "./http";
import { type Actor, serviceDate } from "./domain";
import { nextServiceDate } from "./preorder-domain";
import { ensureToppingSchema } from "./topping-schema";
import { ensureRefundSchema } from "./refund-store";
import { ensureProductDeletionSchema } from "./product-deletion-schema";
import { assertProductNotDeleted, lockProductChef } from "./product-deletions";
import { catalogChanged, preorderSettings } from "./preorders";
import { AVAILABLE_MENU_SQL, catalogScope } from "./menu-availability";
import {
  type Topping,
  type ChefTopping,
  type ToppingChoice,
  type OrderLineInput,
  toppingTotal,
  toppingKey,
} from "./toppings";

const version = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const marks = (ids: unknown[]) => ids.map(() => "?").join(",");
type Stored = ChefTopping & { product_id: string };
function listVersion(list: ChefTopping[]) {
  return version(
    list.map((t) => [t.id, t.name, t.price, t.ingredients, !!t.active]),
  );
}
export async function chefToppings(
  chefId: string,
  products: Record<string, unknown>[],
  menus: Record<string, unknown>[],
) {
  await ensureToppingSchema();
  const [all, exceptions] = await Promise.all([
    rows<Stored>(
      "SELECT t.id,t.product_id,t.name,t.price,t.ingredients,t.active FROM product_toppings t JOIN products p ON p.id=t.product_id WHERE p.chef_id=? AND t.deleted_at IS NULL ORDER BY t.product_id,t.sort_order",
      [chefId],
    ),
    menus.length
      ? rows<{ menu_id: string; topping_id: string }>(
          "SELECT menu_id,topping_id FROM menu_topping_unavailable WHERE menu_id IN (" +
            marks(menus) +
            ")",
          menus.map((m) => m.id),
        )
      : [],
  ]);
  const byProduct = new Map<string, ChefTopping[]>();
  for (const { product_id, ...t } of all) {
    const list = byProduct.get(product_id) || [];
    list.push({ ...t, active: !!t.active });
    byProduct.set(product_id, list);
  }
  const off = new Set(exceptions.map((e) => e.menu_id + ":" + e.topping_id));
  for (const p of products) {
    const ts = byProduct.get(String(p.id)) || [];
    p.toppings = ts;
    p.toppingVersion = listVersion(ts);
  }
  for (const m of menus)
    m.toppings = (byProduct.get(String(m.product_id)) || [])
      .filter((t) => t.active)
      .map((t) => ({ ...t, available: !off.has(m.id + ":" + t.id) }));
}
export async function saveToppings(
  db: DB,
  productId: string,
  items: (Omit<ChefTopping, "id"> & { id?: string })[],
  expected?: string,
) {
  const current = await rows<Stored>(
    "SELECT id,name,price,ingredients,active FROM product_toppings WHERE product_id=? AND deleted_at IS NULL ORDER BY sort_order FOR UPDATE",
    [productId],
    db,
  );
  if ((expected ?? listVersion([])) !== listVersion(current))
    throw new AppError(
      "Topping đã thay đổi trên thiết bị khác. Hãy mở lại món.",
      409,
    );
  const now = sqlDate();
  for (const t of current)
    if (!items.some((i) => i.id === t.id))
      await exec(
        "UPDATE product_toppings SET deleted_at=?,active=FALSE,updated_at=? WHERE id=?",
        [now, now, t.id],
        db,
      );
  for (const [index, t] of items.entries()) {
    const values = [t.name, t.price, t.ingredients || "", index, t.active, now];
    if (t.id) {
      if (!current.some((c) => c.id === t.id))
        throw new AppError("Topping không thuộc món này.", 400);
      await exec(
        "UPDATE product_toppings SET name=?,price=?,ingredients=?,sort_order=?,active=?,updated_at=? WHERE id=?",
        [...values, t.id],
        db,
      );
    } else
      await exec(
        "INSERT INTO product_toppings(name,price,ingredients,sort_order,active,updated_at,id,product_id) VALUES(?,?,?,?,?,?,?,?)",
        [...values, randomUUID(), productId],
        db,
      );
  }
}
export async function setMenuTopping(
  user: Actor,
  menuId: string,
  input: unknown,
) {
  const b = z
    .object({ toppingId: z.uuid(), available: z.boolean() })
    .parse(input);
  await Promise.all([ensureToppingSchema(), ensureProductDeletionSchema()]);
  return transaction(async (db) => {
    const chef = await lockProductChef(user, db);
    const [m] = await rows<{ product_id: string }>(
      "SELECT m.product_id FROM daily_menu m JOIN products p ON p.id=m.product_id JOIN kitchen_sessions k ON k.id=m.session_id WHERE m.id=? AND p.chef_id=? AND k.chef_id=? AND k.service_date IN (?,?) AND m.cutoff_at>? FOR UPDATE",
      [menuId, chef.id, chef.id, serviceDate(), nextServiceDate(), sqlDate()],
      db,
    );
    if (!m) throw new AppError("Không tìm thấy bữa còn nhận.", 404);
    await assertProductNotDeleted(m.product_id, db);
    const [t] = await rows(
      "SELECT id FROM product_toppings WHERE id=? AND product_id=? AND active=TRUE AND deleted_at IS NULL FOR UPDATE",
      [b.toppingId, m.product_id],
      db,
    );
    if (!t) throw new AppError("Topping không còn bán cho món này.", 409);
    if (b.available)
      await exec(
        "DELETE FROM menu_topping_unavailable WHERE menu_id=? AND topping_id=?",
        [menuId, b.toppingId],
        db,
      );
    else
      await exec(
        "INSERT INTO menu_topping_unavailable VALUES(?,?,?) ON DUPLICATE KEY UPDATE updated_at=VALUES(updated_at)",
        [menuId, b.toppingId, sqlDate()],
        db,
      );
    await catalogChanged(db);
    return { ok: true };
  });
}
export async function availableToppingMenus(ids: string[]) {
  if (!ids.length) return new Set<string>();
  await ensureToppingSchema();
  const result = await rows<{ id: string }>(
    `SELECT DISTINCT m.id FROM daily_menu m JOIN product_toppings t ON t.product_id=m.product_id
 LEFT JOIN menu_topping_unavailable x ON x.menu_id=m.id AND x.topping_id=t.id
 WHERE m.id IN (${marks(ids)}) AND t.active=TRUE AND t.deleted_at IS NULL AND x.topping_id IS NULL`,
    ids,
  );
  return new Set(result.map((r) => r.id));
}
export async function menuToppings(ids: string[], db?: DB) {
  const map = new Map<string, ToppingChoice[]>();
  if (!ids.length) return map;
  if (!db) await ensureToppingSchema();
  const data = await rows<Topping & { menu_id: string; off_id: string | null }>(
    `SELECT m.id menu_id,t.id,t.name,t.price,t.ingredients,x.topping_id off_id
 FROM daily_menu m JOIN product_toppings t ON t.product_id=m.product_id
 LEFT JOIN menu_topping_unavailable x ON x.menu_id=m.id AND x.topping_id=t.id
 WHERE m.id IN (${marks(ids)}) AND t.active=TRUE AND t.deleted_at IS NULL ORDER BY m.id,t.sort_order` +
      (db ? " FOR UPDATE" : ""),
    ids,
    db,
  );
  for (const { menu_id, off_id, ...t } of data) {
    const list = map.get(menu_id) || [];
    list.push({ ...t, available: !off_id });
    map.set(menu_id, list);
  }
  return map;
}
export async function publicToppings(menuId: string) {
  await ensureRefundSchema();
  await Promise.all([ensureProductDeletionSchema(), ensureToppingSchema()]);
  const scope = catalogScope(
    "all",
    new Date(),
    (await preorderSettings()).enabled,
  );
  const [m] = await rows<{ stock: number }>(
    `SELECT m.stock FROM (SELECT CAST(? AS DATETIME(3)) now_at) clock CROSS JOIN daily_menu m JOIN products p ON p.id=m.product_id
 JOIN kitchen_sessions k ON k.id=m.session_id JOIN meal_settings ms ON ms.id=m.meal_id
 JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id
 LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
 WHERE m.id=? AND p.active=TRUE AND c.status='approved' AND u.active=TRUE AND ${AVAILABLE_MENU_SQL} AND ${scope.sql}`,
    [sqlDate(), menuId, ...scope.values],
  );
  if (!m)
    throw new AppError(
      "Món đã hết suất hoặc ngừng nhận.",
      409,
      "MENU_UNAVAILABLE",
    );
  return {
    stock: m.stock,
    toppings: (await menuToppings([menuId])).get(menuId) || [],
  };
}
export function priceSelection(
  item: OrderLineInput,
  basePrice: number,
  choices: ToppingChoice[] = [],
  confirm = false,
) {
  const ids = item.toppingIds || [];
  const toppings = choices
    .filter((t) => t.available && ids.includes(t.id))
    .map(({ id, name, price, ingredients }) => ({
      id,
      name,
      price,
      ingredients,
    }));
  if (toppings.length !== ids.length)
    throw new AppError(
      "Có topping đã hết hoặc ngừng bán. Hãy sửa món trong giỏ.",
      409,
      "TOPPING_UNAVAILABLE",
      item.lineId,
    );
  const selection = version([item.menuId, basePrice, toppingKey(toppings)]);
  if (
    confirm &&
    (ids.length || item.expectedSelection) &&
    item.expectedSelection !== selection
  )
    throw new AppError(
      "Giá hoặc topping đã thay đổi. Vui lòng xác nhận lại.",
      409,
      "QUOTE_CHANGED",
      item.lineId,
    );
  return {
    basePrice,
    price: basePrice + toppingTotal(toppings),
    toppings,
    selection,
  };
}
export async function withToppings<T extends { id?: unknown }>(items: T[]) {
  if (!items.length) return [] as (T & { toppings: Topping[] })[];
  await ensureToppingSchema();
  const data = await rows<Topping & { order_item_id: string }>(
    `SELECT order_item_id,topping_id id,name,unit_price price,ingredients FROM order_item_toppings WHERE order_item_id IN (${marks(items)}) ORDER BY order_item_id,sort_order`,
    items.map((i) => i.id),
  );
  const map = new Map<string, Topping[]>();
  for (const { order_item_id, ...t } of data) {
    const list = map.get(order_item_id) || [];
    list.push(t);
    map.set(order_item_id, list);
  }
  return items.map((i) => ({ ...i, toppings: map.get(String(i.id)) || [] }));
}
export async function snapshotToppings(
  db: DB,
  itemId: string,
  items: Topping[],
) {
  if (items.length)
    await exec(
      "INSERT INTO order_item_toppings (order_item_id,topping_id,name,unit_price,ingredients,sort_order) VALUES " +
        items.map(() => "(?,?,?,?,?,?)").join(","),
      items.flatMap((t, i) => [
        itemId,
        t.id,
        t.name,
        t.price,
        t.ingredients || "",
        i,
      ]),
      db,
    );
}
