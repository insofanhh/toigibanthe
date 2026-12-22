import { z } from "zod";
import { AppError } from "./http";

// Shared checkout contract. Prices are VND/km, boundaries and routes are metres.
// A band starts immediately after its predecessor. Only the last may be unbounded.
export const deliveryBandsSchema = z
  .array(
    z
      .object({
        upToMeters: z.number().int().positive().nullable(),
        pricePerKm: z.number().int().min(0).max(20_000),
      })
      .strict(),
  )
  .min(1)
  .superRefine((bands, ctx) => {
    let previous = 0;
    for (const [i, band] of bands.entries()) {
      const end = band.upToMeters;
      if (end === null ? i !== bands.length - 1 : end <= previous)
        ctx.addIssue({
          code: "custom",
          path: [i, "upToMeters"],
          message: "Mốc km phải tăng dần. Chỉ vùng cuối được để mở.",
        });
      if (end !== null) previous = end;
    }
  });

export type DeliveryBand = z.infer<typeof deliveryBandsSchema>[number];
export function parseDeliveryKilometres(text: string) {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,3})?$/.test(normalized)) return null;
  const metres = Math.round(Number(normalized) * 1000);
  return Number.isSafeInteger(metres) ? metres : null;
}
type Pricing = {
  // null explicitly means the chef uses the existing platform pricing.
  bands: readonly DeliveryBand[] | null;
  platform: { baseFee: number; perKm: number };
  routeMeters: number | null;
  straightLineKm: number;
  radiusKm: number;
  subtotal: number;
  voucherAmount: number;
};

function requireRoute(value: number | null) {
  if (value === null || !Number.isSafeInteger(value) || value < 0)
    throw new AppError(
      "Chưa tính được đường giao. Vui lòng thử lại.",
      503,
      "ROUTE_UNAVAILABLE",
    );
  return value;
}

function amount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647)
    throw new AppError("Số tiền không hợp lệ.", 400, "INVALID_AMOUNT");
  return value;
}

export function priceDelivery(input: Pricing) {
  const { straightLineKm, radiusKm, routeMeters, bands, platform } = input;
  if (
    !Number.isFinite(straightLineKm) ||
    straightLineKm < 0 ||
    !Number.isFinite(radiusKm) ||
    radiusKm < 0.5 ||
    radiusKm > 20
  )
    throw new AppError(
      "Khoảng cách hoặc bán kính không hợp lệ.",
      400,
      "INVALID_DISTANCE",
    );
  if (straightLineKm > radiusKm)
    throw new AppError(
      "Địa chỉ nằm ngoài bán kính giao của bếp.",
      400,
      "OUTSIDE_RADIUS",
    );
  const subtotal = amount(input.subtotal);
  const discount = Math.min(subtotal, amount(input.voucherAmount));
  const finish = (deliveryFee: number) => ({
    subtotal,
    discount,
    deliveryFee: amount(deliveryFee),
    total: amount(subtotal - discount + deliveryFee),
  });
  if (bands === null) {
    const rate = amount(platform.perKm);
    const units = rate ? Math.ceil(requireRoute(routeMeters) / 1000) : 0;
    return {
      source: "platform" as const,
      routeMeters,
      baseFee: amount(platform.baseFee),
      pricePerKm: rate,
      ...finish(platform.baseFee + units * rate),
    };
  }

  const table = deliveryBandsSchema.parse(bands);
  const metres = requireRoute(routeMeters);
  const segments: {
    fromMeters: number;
    toMeters: number;
    pricePerKm: number;
  }[] = [];
  let fromMeters = 0;
  let scaled = 0;
  for (const { upToMeters, pricePerKm } of table) {
    if (fromMeters === metres) break;
    const toMeters = Math.min(upToMeters ?? metres, metres);
    scaled += (toMeters - fromMeters) * pricePerKm;
    segments.push({ fromMeters, toMeters, pricePerKm });
    fromMeters = toMeters;
  }
  if (fromMeters < metres)
    throw new AppError(
      "Tuyến đường vượt vùng tính phí của bếp.",
      400,
      "OUTSIDE_PRICE_BANDS",
    );
  if (!Number.isSafeInteger(scaled + 500_000))
    throw new AppError("Phí giao vượt giới hạn.", 400, "INVALID_AMOUNT");
  // 1,000 metres/km × 1,000 VND per rounding unit. Halfway rounds up.
  const fee = Math.floor((scaled + 500_000) / 1_000_000) * 1000;
  return {
    source: "chef" as const,
    routeMeters: metres,
    segments,
    ...finish(fee),
  };
}

export function assertDeliveryQuote(
  expected: { deliveryFee: number; total: number },
  current: { deliveryFee: number; total: number },
) {
  if (
    expected.deliveryFee !== current.deliveryFee ||
    expected.total !== current.total
  )
    throw new AppError(
      "Phí giao hoặc tổng tiền đã thay đổi. Vui lòng xác nhận lại.",
      409,
      "QUOTE_CHANGED",
    );
}

export type DeliveryPricingQuote = ReturnType<typeof priceDelivery> & {
  pricingVersion?: number;
};
