"use client";
import { money } from "@/lib/domain";
import type { DeliveryPricingQuote } from "@/lib/delivery-pricing";
export function DeliveryFeeBreakdown({
  value,
}: {
  value?: DeliveryPricingQuote | null;
}) {
  if (!value) return null;
  const km = (metres: number) =>
    new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(
      metres / 1000,
    );
  const raw =
    value.source === "chef"
      ? value.segments.reduce(
          (sum, s) => sum + ((s.toMeters - s.fromMeters) * s.pricePerKm) / 1000,
          0,
        )
      : value.deliveryFee;
  return (
    <details className="delivery-fee-breakdown">
      <summary>
        Chi tiết phí giao
        {value.routeMeters !== null
          ? " · " + km(value.routeMeters) + " km"
          : ""}
      </summary>
      <div>
        {value.source === "chef" ? (
          <>
            {value.segments.map((s, i) => (
              <p key={i}>
                <span>
                  {km(s.toMeters - s.fromMeters)} km × {money(s.pricePerKm)}/km
                </span>
                <span>
                  {money(((s.toMeters - s.fromMeters) * s.pricePerKm) / 1000)}
                </span>
              </p>
            ))}
            <p>
              <span>Trước làm tròn</span>
              <span>{money(raw)}</span>
            </p>
            <small>Làm tròn đến 1.000đ gần nhất.</small>
          </>
        ) : (
          <small>Áp dụng giá giao của hệ thống.</small>
        )}
        <p>
          <strong>Phí giao</strong>
          <strong>
            {value.deliveryFee === 0 ? "Miễn phí" : money(value.deliveryFee)}
          </strong>
        </p>
      </div>
    </details>
  );
}
