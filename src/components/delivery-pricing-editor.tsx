"use client";
import { Plus, Trash2 } from "lucide-react";
import {
  deliveryBandsSchema,
  parseDeliveryKilometres,
  priceDelivery,
  type DeliveryBand,
} from "@/lib/delivery-pricing";
import { money } from "@/lib/domain";
import { useState } from "react";
import { AppSelect } from "./app-select";

export type PricingDraft = {
  enabled: boolean;
  version: number;
  open: boolean;
  rows: { km: string; rate: string }[];
};
export function pricingDraft(value?: {
  enabled: boolean;
  version: number;
  bands: DeliveryBand[];
}): PricingDraft {
  return {
    enabled: value?.enabled || false,
    version: value?.version || 0,
    open: value?.bands.at(-1)?.upToMeters === null,
    rows: (value?.bands.length
      ? value.bands
      : [
          { upToMeters: 2000, pricePerKm: 5000 },
          { upToMeters: 5000, pricePerKm: 6000 },
        ]
    ).map((b) => ({
      km: b.upToMeters === null ? "" : String(b.upToMeters / 1000),
      rate: String(b.pricePerKm),
    })),
  };
}
export function draftBands(draft: PricingDraft) {
  const bands = draft.rows.map((r, i) => ({
    upToMeters:
      draft.open && i === draft.rows.length - 1
        ? null
        : (parseDeliveryKilometres(r.km) ?? -1),
    pricePerKm: /^\d+$/.test(r.rate.trim()) ? Number(r.rate) : -1,
  }));
  return deliveryBandsSchema.safeParse(bands);
}

export function DeliveryPricingEditor({
  value,
  onChange,
  disabled,
  radiusKm,
}: {
  value: PricingDraft;
  onChange: (value: PricingDraft) => void;
  disabled: boolean;
  radiusKm: number;
}) {
  const [sample, setSample] = useState("2,4");
  const parsed = draftBands(value);
  const sampleMetres = parseDeliveryKilometres(sample);
  let preview: number | null = null;
  let previewError = "";
  if (parsed.success && sampleMetres !== null) {
    try {
      preview = priceDelivery({
        bands: parsed.data,
        platform: { baseFee: 0, perKm: 0 },
        routeMeters: sampleMetres,
        straightLineKm: 0,
        radiusKm: 5,
        subtotal: 0,
        voucherAmount: 0,
      }).deliveryFee;
    } catch {
      previewError = "Khoảng cách vượt vùng cuối.";
    }
  }
  const change = (i: number, field: "km" | "rate", text: string) =>
    onChange({
      ...value,
      rows: value.rows.map((r, j) => (j === i ? { ...r, [field]: text } : r)),
    });
  const last = value.rows.at(-1);
  return (
    <section className="delivery-pricing-editor" aria-label="Cài đặt phí giao">
      <h3>Phí giao</h3>
      <AppSelect
        value={value.enabled ? "chef" : "platform"}
        disabled={disabled}
        aria-label="Cách tính phí giao"
        onChange={(e) =>
          onChange({ ...value, enabled: e.target.value === "chef" })
        }
      >
        <option value="platform">Theo hệ thống</option>
        <option value="chef">Tự đặt giá</option>
      </AppSelect>
      {value.enabled && (
        <>
          <p className="muted small">
            Tính lũy tiến theo đường đi. Tổng phí làm tròn đến 1.000đ.
          </p>
          {value.rows.map((row, i) => {
            const previous = i ? value.rows[i - 1].km : "0";
            const open = i === value.rows.length - 1 && value.open;
            const issue = parsed.success
              ? null
              : parsed.error.issues.find((e) => e.path[0] === i);
            return (
              <div className="delivery-band" key={i}>
                <div className="spread">
                  <span>
                    {i === 0 ? "Từ 0" : "Trên " + previous} km
                    {open ? " trở lên" : ""}
                  </span>
                  {i === value.rows.length - 1 && i > 0 && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Xóa vùng cuối"
                      disabled={disabled}
                      onClick={() =>
                        onChange({ ...value, rows: value.rows.slice(0, -1) })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
                <div className="delivery-band-fields">
                  {!open && (
                    <label>
                      Đến km
                      <input
                        aria-label={"Mốc cuối vùng " + (i + 1)}
                        inputMode="decimal"
                        value={row.km}
                        onChange={(e) => change(i, "km", e.target.value)}
                        disabled={disabled}
                      />
                    </label>
                  )}
                  <label>
                    Đơn giá · đ/km
                    <input
                      aria-label={"Đơn giá vùng " + (i + 1)}
                      inputMode="numeric"
                      value={row.rate}
                      onChange={(e) => change(i, "rate", e.target.value)}
                      disabled={disabled}
                    />
                  </label>
                </div>
                {issue && (
                  <p className="field-error" role="alert">
                    Kiểm tra mốc km và đơn giá của vùng này.
                  </p>
                )}
              </div>
            );
          })}
          <label className="delivery-pricing-toggle">
            <input
              type="checkbox"
              aria-label="Không giới hạn mốc cuối"
              checked={value.open}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, open: e.target.checked })}
            />
            Không giới hạn mốc cuối
          </label>
          <button
            type="button"
            className="text-button"
            disabled={disabled || value.open}
            onClick={() =>
              onChange({
                ...value,
                rows: [
                  ...value.rows,
                  {
                    km: String(
                      (parseDeliveryKilometres(last?.km || "0") || 0) / 1000 +
                        1,
                    ),
                    rate: last?.rate || "0",
                  },
                ],
              })
            }
          >
            <Plus size={16} /> Thêm vùng
          </button>
          {parsed.success &&
            !value.open &&
            last?.km &&
            (parseDeliveryKilometres(last.km) ?? 0) < radiusKm * 1000 && (
              <p className="muted small">
                Vùng cuối nhỏ hơn bán kính. Một số địa chỉ có thể không đặt
                được.
              </p>
            )}
          <div className="delivery-price-preview">
            <label>
              Tính thử · km
              <input
                aria-label="Khoảng cách tính thử"
                value={sample}
                inputMode="decimal"
                onChange={(e) => setSample(e.target.value)}
                disabled={disabled}
              />
            </label>
            <output>{preview === null ? "—" : money(preview)}</output>
          </div>
          {sampleMetres === null && (
            <p className="field-error">
              Nhập số km, tối đa 3 chữ số thập phân.
            </p>
          )}
          {previewError && <p className="field-error">{previewError}</p>}
        </>
      )}
    </section>
  );
}
