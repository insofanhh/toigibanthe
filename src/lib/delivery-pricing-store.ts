import { randomUUID } from "node:crypto";
import { exec, rows, sqlDate, transaction, type DB } from "./db";
import { AppError } from "./http";
import { type Actor } from "./domain";
import { deliveryBandsSchema, type DeliveryBand } from "./delivery-pricing";
import { kitchenSettingsSchema } from "./validation";
import { catalogChanged } from "./preorders";

const statements = [
  `CREATE TABLE IF NOT EXISTS chef_delivery_pricing (
    chef_id VARCHAR(36) PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE,
    bands JSON NOT NULL, version INT NOT NULL, updated_at DATETIME(3) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS order_delivery_pricing (
    order_id VARCHAR(36) PRIMARY KEY, source VARCHAR(16) NOT NULL,
    pricing_version INT, route_meters INT, breakdown JSON NOT NULL)`,
];
let ready: Promise<void> | null = null;
export function ensureDeliveryPricingSchema() {
  return (ready ||= (async () => {
    for (const sql of statements) await exec(sql);
  })().catch((e) => {
    ready = null;
    throw e;
  }));
}
export type ChefDeliveryPricing = {
  enabled: boolean;
  version: number;
  bands: DeliveryBand[];
};
export async function chefDeliveryPricing(
  chefId: string,
  db?: DB,
): Promise<ChefDeliveryPricing> {
  const [saved] = await rows<{
    enabled: number;
    version: number;
    bands: unknown;
  }>(
    "SELECT enabled,version,bands FROM chef_delivery_pricing WHERE chef_id=?",
    [chefId],
    db,
  );
  const bands =
    saved &&
    (typeof saved.bands === "string" ? JSON.parse(saved.bands) : saved.bands);
  return saved
    ? {
        enabled: Boolean(saved.enabled),
        version: Number(saved.version),
        bands:
          !saved.enabled && Array.isArray(bands) && !bands.length
            ? []
            : deliveryBandsSchema.parse(bands),
      }
    : { enabled: false, version: 0, bands: [] };
}
export async function platformDeliveryPricing(db?: DB) {
  const [setting] = await rows<{ value: any }>(
    "SELECT value FROM platform_settings WHERE id='delivery'",
    [],
    db,
  );
  const fee =
    typeof setting?.value === "string"
      ? JSON.parse(setting.value)
      : setting?.value;
  return fee || { baseFee: 15000, perKm: 0 };
}
export async function savedDeliveryPricing(orderId: string) {
  await ensureDeliveryPricingSchema();
  const [saved] = await rows<{ breakdown: any }>(
    "SELECT breakdown FROM order_delivery_pricing WHERE order_id=?",
    [orderId],
  );
  return saved
    ? typeof saved.breakdown === "string"
      ? JSON.parse(saved.breakdown)
      : saved.breakdown
    : null;
}

export async function saveKitchenSettings(user: Actor, input: unknown) {
  if (!["chef", "admin"].includes(user.role))
    throw new AppError("Không có quyền cập nhật bếp.", 403);
  const b = kitchenSettingsSchema.parse(input);
  await ensureDeliveryPricingSchema();
  return transaction(async (db) => {
    // All settings and checkout operations lock the chef before its pricing.
    const [chef] = await rows<{ id: string; status: string; active: number }>(
      "SELECT c.id,c.status,u.active FROM chefs c JOIN users u ON u.id=c.user_id WHERE c.user_id=? FOR UPDATE",
      [user.id],
      db,
    );
    if (!chef || chef.status !== "approved" || !chef.active)
      throw new AppError("Bếp chưa được duyệt hoặc đang tạm ngưng.", 403);
    const old = await chefDeliveryPricing(chef.id, db);
    let pricing = old;
    if (b.deliveryPricing) {
      const value = b.deliveryPricing;
      if (value.version !== old.version)
        throw new AppError(
          "Cài đặt đã thay đổi ở nơi khác. Tải lại trước khi lưu.",
          409,
          "PRICING_CHANGED",
        );
      const bands = value.bands || old.bands;
      // A disabled, never-configured chef may retain an empty draft.
      const savedBands = bands.length ? deliveryBandsSchema.parse(bands) : [];
      pricing = {
        enabled: value.enabled,
        version: old.version + 1,
        bands: savedBands,
      };
      await exec(
        `INSERT INTO chef_delivery_pricing (chef_id,enabled,bands,version,updated_at) VALUES (?,?,?,?,?)
         ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),bands=VALUES(bands),version=VALUES(version),updated_at=VALUES(updated_at)`,
        [
          chef.id,
          pricing.enabled,
          JSON.stringify(pricing.bands),
          pricing.version,
          sqlDate(),
        ],
        db,
      );
      await exec(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?)",
        [
          randomUUID(),
          user.id,
          "chef.delivery.pricing",
          chef.id,
          JSON.stringify({ before: old, after: pricing }),
          sqlDate(),
        ],
        db,
      );
    }
    await exec(
      "UPDATE chefs SET address=?,area=?,lat=?,lng=?,radius_km=?,bio=? WHERE id=?",
      [b.address, b.area, b.lat, b.lng, b.radiusKm, b.bio, chef.id],
      db,
    );
    await catalogChanged(db);
    return { ok: true, deliveryPricing: pricing };
  });
}
