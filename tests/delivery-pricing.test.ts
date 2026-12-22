import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertDeliveryQuote,
  deliveryBandsSchema,
  priceDelivery,
  parseDeliveryKilometres,
  type DeliveryBand,
} from "../src/lib/delivery-pricing";
import { kitchenSettingsSchema } from "../src/lib/validation";
import { sepayQR } from "../src/lib/sepay-qr";

const bands = [
  { upToMeters: 2000, pricePerKm: 5000 },
  { upToMeters: 5000, pricePerKm: 6000 },
];
test("Nhập km bằng dấu phẩy hoặc chấm, không coi ô trống là miễn phí", () => {
  assert.equal(parseDeliveryKilometres(" 2,4 "), 2400);
  assert.equal(parseDeliveryKilometres("2.4"), 2400);
  assert.equal(parseDeliveryKilometres("2.001"), 2001);
  assert.equal(parseDeliveryKilometres("0"), 0);
  for (const value of ["", " ", "-1", "2,0001", "1e3", "2.4.5", "Infinity"])
    assert.equal(parseDeliveryKilometres(value), null);
});
test("Cài đặt tương thích form cũ, bảng giá bật phải hợp lệ", () => {
  const fields = {
    address: "Địa chỉ thử nghiệm",
    area: "Phường 1",
    lat: 10,
    lng: 106,
    radiusKm: 5,
    bio: "",
  };
  assert.ok(kitchenSettingsSchema.safeParse(fields).success);
  assert.ok(
    kitchenSettingsSchema.safeParse({
      ...fields,
      deliveryPricing: { enabled: false, version: 1 },
    }).success,
  );
  assert.ok(
    kitchenSettingsSchema.safeParse({
      ...fields,
      deliveryPricing: { enabled: true, version: 0, bands },
    }).success,
  );
  for (const data of [
    { enabled: true, version: 0, bands: [] },
    { enabled: true, version: 0 },
    { enabled: true, version: -1, bands },
  ])
    assert.equal(
      kitchenSettingsSchema.safeParse({ ...fields, deliveryPricing: data })
        .success,
      false,
    );
});
type Input = Parameters<typeof priceDelivery>[0];
const price = (routeMeters: number | null, changes: Partial<Input> = {}) =>
  priceDelivery({
    bands,
    platform: { baseFee: 15000, perKm: 2000 },
    routeMeters,
    straightLineKm: Math.min((routeMeters ?? 0) / 1000, 2),
    radiusKm: 5,
    subtotal: 69000,
    voucherAmount: 0,
    ...changes,
  });

// Expected fees are fixed examples, independent of the implementation.
for (const [metres, fee] of [
  [0, 0],
  [1, 0],
  [99, 0],
  [100, 1000],
  [101, 1000],
  [1000, 5000],
  [1999, 10000],
  [2000, 10000],
  [2001, 10000],
  [2400, 12000],
  [2416, 12000],
  [2417, 13000],
  [2500, 13000],
  [3000, 16000],
  [5000, 28000],
]) {
  test(`Lũy tiến · ${metres} m → ${fee}đ, cộng đúng một lần vào tổng`, () => {
    const q = price(metres);
    assert.equal(q.source, "chef");
    assert.equal(q.deliveryFee, fee);
    assert.equal(q.total, 69000 + fee);
  });
}

test("Đúng 2 km chỉ dùng vùng đầu, mét thứ 2.001 tính ở vùng thứ hai", () => {
  const first = price(2000),
    next = price(2001);
  assert.ok(first.source === "chef" && next.source === "chef");
  assert.deepEqual(first.segments, [
    { fromMeters: 0, toMeters: 2000, pricePerKm: 5000 },
  ]);
  assert.deepEqual(next.segments, [
    ...first.segments,
    { fromMeters: 2000, toMeters: 2001, pricePerKm: 6000 },
  ]);
});

test("Cùng 2,4 km, bếp khác áp bảng giá khác, không cộng phí nền của admin", () => {
  assert.equal(
    price(2400, { bands: [{ upToMeters: 5000, pricePerKm: 5000 }] })
      .deliveryFee,
    12000,
  );
  assert.equal(
    price(2400, { bands: [{ upToMeters: 5000, pricePerKm: 8000 }] })
      .deliveryFee,
    19000,
  );
});

test("Cộng rồi mới làm tròn · 4.400đ + 6.400đ → 11.000đ", () => {
  assert.equal(
    price(2400, {
      bands: [
        { upToMeters: 800, pricePerKm: 5500 },
        { upToMeters: 3000, pricePerKm: 4000 },
      ],
    }).deliveryFee,
    11000,
  );
});

test("Lẻ đúng 500đ sau nhiều vùng làm tròn lên · 10.000đ + 1.500đ", () => {
  assert.equal(price(2250).deliveryFee, 12000);
  assert.equal(price(2249).deliveryFee, 11000);
});

test("Miễn phí vùng đầu và tính lũy tiến qua ba vùng, vùng cuối mở", () => {
  const table = [
    { upToMeters: 1000, pricePerKm: 0 },
    { upToMeters: 3000, pricePerKm: 4000 },
    { upToMeters: null, pricePerKm: 7000 },
  ];
  assert.equal(price(1000, { bands: table }).deliveryFee, 0);
  assert.equal(
    price(5500, { bands: table, straightLineKm: 5 }).deliveryFee,
    26000,
  );
});

test("Trong bán kính nhưng đường vòng vượt vùng cuối hữu hạn thì chặn", () => {
  assert.throws(() => price(5001), { code: "OUTSIDE_PRICE_BANDS" });
});
test("Bán kính kiểm tra riêng với tuyến Goong, biên bằng được nhận", () => {
  assert.equal(price(5000, { straightLineKm: 5 }).deliveryFee, 28000);
  assert.throws(
    () =>
      price(5100, {
        straightLineKm: 5.001,
        bands: [{ upToMeters: null, pricePerKm: 0 }],
      }),
    { code: "OUTSIDE_RADIUS" },
  );
});
test("Thiếu tuyến hoặc tuyến sai không được tự đổi sang miễn phí", () => {
  for (const metres of [null, -1, 0.5, NaN, Infinity])
    assert.throws(() => price(metres, { straightLineKm: 0.3 }), {
      code: "ROUTE_UNAVAILABLE",
      status: 503,
    });
});
test("Cùng vị trí trong bán kính, phí chỉ thay đổi theo tuyến thực tế", () => {
  assert.equal(price(2400, { straightLineKm: 1.8 }).deliveryFee, 12000);
  assert.equal(price(3200, { straightLineKm: 1.8 }).deliveryFee, 17000);
  assert.equal(price(3200, { straightLineKm: 2.9 }).deliveryFee, 17000);
});
test("Bán kính và khoảng cách không hợp lệ bị từ chối", () => {
  for (const fields of [
    { straightLineKm: NaN },
    { straightLineKm: -1 },
    { radiusKm: 0 },
    { radiusKm: 21 },
  ])
    assert.throws(() => price(2500, fields), { code: "INVALID_DISTANCE" });
});
test("Không được lưu bảng trống, mốc trùng, đảo thứ tự, chồng lấn hoặc đơn giá sai", () => {
  for (const invalid of [
    [],
    [bands[0], bands[0]],
    [bands[1], bands[0]],
    [{ upToMeters: null, pricePerKm: 1 }, bands[1]],
    [{ upToMeters: 0, pricePerKm: 5000 }],
    [{ upToMeters: 2000.2, pricePerKm: 5000 }],
    [{ ...bands[0], fromMeters: 100 }],
    ...[-1, 1.5, 20001, NaN, Infinity, "5000", null].map((pricePerKm) => [
      { upToMeters: 2000, pricePerKm },
    ]),
  ])
    assert.equal(deliveryBandsSchema.safeParse(invalid).success, false);
  assert.equal(
    deliveryBandsSchema.safeParse([{ upToMeters: null, pricePerKm: 20000 }])
      .success,
    true,
  );
  assert.throws(() => price(1000, { bands: [] }));
});
test("Bếp chưa cấu hình giữ nguyên phí cũ, kể cả cấu hình cố định không cần tuyến", () => {
  const old = price(2400, { bands: null });
  assert.equal(old.source, "platform");
  assert.equal(old.deliveryFee, 21000);
  assert.equal(
    price(null, { bands: null, platform: { baseFee: 15000, perKm: 0 } })
      .deliveryFee,
    15000,
  );
  assert.throws(() => price(null, { bands: null }), {
    code: "ROUTE_UNAVAILABLE",
  });
});
test("Voucher chỉ giảm tiền món, mỗi đơn chịu một phí dù nhiều phần", () => {
  assert.equal(
    price(2400, { subtotal: 3 * 69000, voucherAmount: 10000 }).total,
    209000,
  );
  const discounted = price(2400, { voucherAmount: 99000 });
  assert.equal(discounted.discount, 69000);
  assert.equal(discounted.total, 12000);
  assert.equal(price(0, { voucherAmount: 69000 }).total, 0);
});
test("Mỗi nhóm giao tính phí độc lập, thay giá không làm đổi báo giá cũ", () => {
  const rates: DeliveryBand[] = bands.map((b) => ({ ...b }));
  const now = price(2400, { bands: rates });
  rates[1].pricePerKm = 10000;
  const preorder = price(2400, { bands: rates });
  assert.equal(now.deliveryFee, 12000);
  assert.equal(preorder.deliveryFee, 14000);
  assert.equal(now.total + preorder.total, 164000);
  assert.ok(now.source === "chef");
  assert.equal(now.segments[1].pricePerKm, 6000);
});
test("Yêu cầu xác nhận lại khi phí đổi, kể cả khi voucher bù đúng phần tăng", () => {
  const initial = price(2400);
  assert.doesNotThrow(() => assertDeliveryQuote(initial, price(2400)));
  for (const updated of [
    price(3000),
    price(3000, { voucherAmount: 4000 }),
    price(2400, { subtotal: 70000 }),
  ])
    assert.throws(() => assertDeliveryQuote(initial, updated), {
      status: 409,
      code: "QUOTE_CHANGED",
    });
});
test("QR SePay nhận đúng tổng món sau voucher cộng phí giao", () => {
  const quote = price(2400, { voucherAmount: 10000 });
  assert.equal(quote.total, 71000);
  const qr = new URL(
    sepayQR({
      bankBin: "970436",
      accountNo: "0000000000",
      accountName: "QA",
      amount: quote.total,
      content: "TGBD0000000000",
    }),
  );
  assert.equal(qr.searchParams.get("amount"), "71000");
});
test("Từ chối số tiền âm, lẻ đồng và vượt sức chứa INT của orders.total", () => {
  for (const fields of [
    { subtotal: -1 },
    { voucherAmount: -1 },
    { subtotal: 99.9 },
    { subtotal: 2147483647 },
  ])
    assert.throws(() => price(2400, fields), { code: "INVALID_AMOUNT" });
});
