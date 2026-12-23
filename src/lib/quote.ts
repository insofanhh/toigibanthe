import { ensureRefundSchema, assertTakingOrders } from "./refund-store";
import { lineProblem, menuQuantities, type OrderLineInput } from "./toppings";
import { menuToppings, priceSelection } from "./topping-store";
import { ensureProductDeletionSchema } from "./product-deletion-schema";
import { assertProductNotDeleted } from "./product-deletions";
import { ensureAutomaticDeliverySlots } from "./automatic-delivery";
import { ensurePreorderSchema } from "./preorder-schema";
import { validateOrderMenu } from "./preorders";
import type { DeliverySelection } from "./preorder-domain";
import { rows, pool } from "./db";
import { AppError } from "./http";
import { haversine, effectivePrice, parseUTC, type Actor } from "./domain";
import { direction } from "./goong";
import { priceDelivery } from "./delivery-pricing";
import {
  ensureDeliveryPricingSchema,
  chefDeliveryPricing,
  platformDeliveryPricing,
} from "./delivery-pricing-store";
export async function quoteOrder(
  user: Actor,
  input: DeliverySelection & {
    items: OrderLineInput[];
    lat: number;
    lng: number;
    voucher?: string;
  },
) {
  await ensureProductDeletionSchema();
  await ensureRefundSchema();
  await ensurePreorderSchema();
  await ensureDeliveryPricingSchema();
  await ensureAutomaticDeliverySlots();
  let delivery: Awaited<ReturnType<typeof validateOrderMenu>> = null;
  let chefId = "",
    mealId = "",
    sessionId = "",
    subtotal = 0;
  const problem = lineProblem(input.items);
  if (problem) throw new AppError(problem);
  const portions = menuQuantities(input.items);
  const options = await menuToppings([
    ...new Set(
      input.items.filter((i) => i.toppingIds?.length).map((i) => i.menuId),
    ),
  ]);
  const details = [];
  let chef: {
    lat: number;
    lng: number;
    radius_km: number;
    account_no: string;
    bank_bin: string;
    account_name: string;
    status: string;
  } | null = null;
  for (const item of input.items) {
    const m = (
      await rows<any>(
        "SELECT m.*,p.price,p.name,p.chef_id,p.active,k.is_open,k.service_date,c.lat,c.lng,c.radius_km,c.account_no,c.account_name,c.status,c.bank_bin,u.active owner_active,ca.active campaign_active,ca.starts_at,ca.ends_at FROM daily_menu m JOIN products p ON p.id=m.product_id JOIN kitchen_sessions k ON k.id=m.session_id JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id LEFT JOIN campaigns ca ON ca.id=m.campaign_id WHERE m.id=?",
        [item.menuId],
      )
    )[0];
    if (m) await assertProductNotDeleted(String(m.product_id));
    if (
      !m ||
      !m.active ||
      !m.enabled ||
      m.status !== "approved" ||
      !m.owner_active ||
      parseUTC(m.cutoff_at).getTime() <= Date.now()
    )
      throw new AppError("Món trong giỏ đã hết suất hoặc ngừng nhận.");
    if (!chefId) await assertTakingOrders(m.chef_id);
    if (m.stock < portions.get(item.menuId)!)
      throw new AppError(
        m.stock
          ? m.name + " chỉ còn " + m.stock + " suất. Hãy giảm số lượng."
          : m.name + " đã hết suất. Hãy bỏ món này khỏi đơn.",
      );
    if (
      chefId &&
      (m.chef_id !== chefId ||
        m.meal_id !== mealId ||
        m.session_id !== sessionId)
    )
      throw new AppError("Giỏ phải gồm một bếp và một bữa.");
    delivery = await validateOrderMenu(m, input, pool());
    chefId = m.chef_id;
    mealId = m.meal_id;
    sessionId = m.session_id;
    chef = m;
    const active =
      Boolean(m.campaign_active) &&
      parseUTC(String(m.starts_at)).getTime() <= Date.now() &&
      parseUTC(String(m.ends_at)).getTime() > Date.now();
    const priced = priceSelection(
      item,
      effectivePrice(
        Number(m.price),
        m.sale_price === null ? null : Number(m.sale_price),
        active,
      ),
      options.get(item.menuId),
    );
    subtotal += priced.price * item.quantity;
    if (subtotal > 2147483647)
      throw new AppError("Tổng tiền vượt giới hạn. Hãy giảm số phần.");
    details.push({
      menuId: item.menuId,
      lineId: item.lineId,
      name: m.name,
      ...priced,
      quantity: item.quantity,
    });
  }
  if (!chef?.account_no || !chef.bank_bin || !chef.account_name)
    throw new AppError("Bếp chưa cấu hình tài khoản nhận tiền.");
  if (haversine(input, chef) > chef.radius_km)
    throw new AppError("Địa chỉ nằm ngoài bán kính giao của bếp.");
  const [pricing, fee] = await Promise.all([
    chefDeliveryPricing(chefId),
    platformDeliveryPricing(),
  ]);
  const route =
    pricing.enabled || fee.perKm > 0 ? await direction(chef, input) : null;
  let discount = 0;
  if (input.voucher) {
    const v = (
      await rows<any>("SELECT * FROM vouchers WHERE code=?", [
        input.voucher.toUpperCase(),
      ])
    )[0];
    if (
      !v ||
      !v.active ||
      v.chef_id !== chefId ||
      v.min_subtotal > subtotal ||
      v.used_count >= v.max_uses ||
      parseUTC(v.expires_at).getTime() <= Date.now() ||
      (
        await rows(
          "SELECT * FROM voucher_redemptions WHERE voucher_id=? AND user_id=?",
          [v?.id || "", user.id],
        )
      ).length
    )
      throw new AppError("Voucher không áp dụng cho đơn này.");
    discount = Math.min(subtotal, v.discount_amount);
  }
  const calculated = priceDelivery({
    bands: pricing.enabled ? pricing.bands : null,
    platform: fee,
    routeMeters: route?.distanceMeters ?? null,
    straightLineKm: haversine(input, chef),
    radiusKm: Number(chef.radius_km),
    subtotal,
    voucherAmount: discount,
  });
  if (calculated.total > 2147483647)
    throw new AppError("Tổng tiền vượt giới hạn. Hãy giảm số phần.");
  return {
    delivery,
    items: details,
    subtotal,
    discount,
    deliveryFee: calculated.deliveryFee,
    total: calculated.total,
    deliveryPricing: { ...calculated, pricingVersion: pricing.version },
  };
}
