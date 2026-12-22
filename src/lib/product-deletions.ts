import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import { AppError } from "./http";
import { type Actor } from "./domain";
import { catalogChanged } from "./preorders";
import { analyticsLive } from "./analytics";
import { ensureProductDeletionSchema } from "./product-deletion-schema";

export async function assertProductNotDeleted(id: string, db?: DB) {
  if (
    (
      await rows(
        "SELECT product_id FROM product_deletions WHERE product_id=?" +
          (db ? " FOR UPDATE" : ""),
        [id],
        db,
      )
    ).length
  )
    throw new AppError("Món đã ngừng bán.", 409, "PRODUCT_DELETED");
}

export async function lockProductChef(user: Actor, db: DB) {
  if (!["chef", "admin"].includes(user.role))
    throw new AppError("Bạn không có quyền cập nhật bếp.", 403);
  const [chef] = await rows<{ id: string; status: string; active: number }>(
    "SELECT c.id,c.status,u.active FROM chefs c JOIN users u ON u.id=c.user_id WHERE c.user_id=? FOR UPDATE",
    [user.id],
    db,
  );
  if (!chef || chef.status !== "approved" || !chef.active)
    throw new AppError("Bếp chưa được duyệt hoặc đang tạm ngưng.", 403);
  return chef;
}

export async function deleteChefProduct(user: Actor, id: string) {
  z.uuid().parse(id);
  await ensureProductDeletionSchema();
  return transaction(async (db) => {
    const chef = await lockProductChef(user, db);
    const [product] = await rows<{ id: string; name: string; active: number }>(
      "SELECT id,name,active FROM products WHERE id=? AND chef_id=? FOR UPDATE",
      [id, chef.id],
      db,
    );
    if (!product) throw new AppError("Không tìm thấy món.", 404);
    const [deleted] = await rows(
      "SELECT product_id FROM product_deletions WHERE product_id=? FOR UPDATE",
      [id],
      db,
    );
    if (deleted) return { ok: true, id, alreadyDeleted: true };
    const at = sqlDate();
    await exec(
      "INSERT INTO product_deletions VALUES (?,?,?)",
      [id, user.id, at],
      db,
    );
    await exec("UPDATE products SET active=FALSE WHERE id=?", [id], db);
    const menus = await exec(
      "UPDATE daily_menu SET enabled=FALSE WHERE product_id=? AND cutoff_at>?",
      [id, at],
      db,
    );
    await exec(
      "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
      [
        randomUUID(),
        user.id,
        "product.deleted",
        id,
        JSON.stringify({
          chefId: chef.id,
          name: product.name,
          active: product.active,
          disabledMenus: menus.affectedRows,
        }),
        at,
      ],
      db,
    );
    await catalogChanged(db);
    await analyticsLive(db, id);
    return { ok: true, id, alreadyDeleted: false };
  });
}

const input = z.object({
  selections: z
    .array(
      z.object({ menuId: z.string().max(36), ids: z.array(z.uuid()).max(10) }),
    )
    .max(100)
    .optional(),
  menuIds: z.array(z.string().min(1).max(36)).max(100),
});
/** Public, deliberately returns no product, location or ownership information. */
export async function cartAvailability(value: unknown) {
  const { menuIds, selections } = input.parse(value);
  const ids = [...new Set(menuIds)].sort();
  await ensureProductDeletionSchema();
  if (!ids.length) return { unavailableMenuIds: [] as string[] };
  const found = await rows<{ id: string }>(
    `SELECT m.id FROM daily_menu m JOIN products p ON p.id=m.product_id
    LEFT JOIN product_deletions d ON d.product_id=p.id
    WHERE m.id IN (${ids.map(() => "?").join(",")}) AND d.product_id IS NULL`,
    ids,
  );
  const available = new Set(found.map((m) => m.id));
  const result = { unavailableMenuIds: ids.filter((id) => !available.has(id)) };
  if (!selections?.length) return result;
  const { menuToppings } = await import("./topping-store");
  const choices = await menuToppings([
    ...new Set(
      selections.map((s) => s.menuId).filter((id) => available.has(id)),
    ),
  ]);
  return {
    ...result,
    unavailableToppings: selections.map((s) => ({
      menuId: s.menuId,
      ids: s.ids.filter(
        (id) => !choices.get(s.menuId)?.some((t) => t.id === id && t.available),
      ),
    })),
  };
}
