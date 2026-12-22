import { test } from "node:test";
import assert from "node:assert/strict";
import { kitchenResponse } from "../src/lib/order-timing";
import {
  haversine,
  cutoffAt,
  effectivePrice,
  serviceDate,
} from "../src/lib/domain";
test("Giao ngay chỉ tính chờ từ khi đủ tiền, ngừng khi bếp bắt đầu nấu", () => {
  const paid = {
    status: "ACCEPTED",
    payment_status: "PAID_AUTO",
    payment_confirmed_at: "2026-12-22 05:00:00.000",
  };
  const start = Date.parse("2026-12-22T05:00:00Z");
  assert.equal(kitchenResponse(paid, start + 299999)?.alert, null);
  assert.equal(kitchenResponse(paid, start + 300000)?.alert, "COOK_REMINDER");
  assert.equal(kitchenResponse(paid, start + 599999)?.overdue, false);
  assert.equal(kitchenResponse(paid, start + 600000)?.alert, "COOK_OVERDUE");
  assert.equal(
    kitchenResponse({ ...paid, kitchen_alert: "COOK_OVERDUE" }, start + 600001)
      ?.alert,
    null,
  );
  for (const status of [
    "PREPARING",
    "CANCELLED",
    "DELIVERING",
    "PLACED",
    "COMPLETED",
  ])
    assert.equal(kitchenResponse({ ...paid, status }, start + 900000), null);
  assert.equal(
    kitchenResponse({ ...paid, payment_status: "PARTIAL" }, start + 900000),
    null,
  );
});
test("Đặt trước tính từ giờ nấu, không phạt bếp nếu khách đồng ý nhận sớm", () => {
  const preorder = {
    status: "ACCEPTED",
    payment_status: "PAID_MANUAL",
    payment_confirmed_at: "2026-12-21 02:00:00.000",
    was_preorder: 1,
    early_allowed: 1,
    prep_minutes: 25,
    route_duration_seconds: 900,
    scheduled_opens_at: "2026-12-22 03:00:00.000",
    delivery_starts_at: "2026-12-22 05:00:00.000",
    delivery_ends_at: "2026-12-22 06:00:00.000",
  };
  const start = Date.parse("2026-12-22T04:20:00Z");
  assert.equal(kitchenResponse(preorder, start - 1)?.start, start);
  assert.equal(kitchenResponse(preorder, start - 1)?.alert, null);
  assert.equal(kitchenResponse(preorder, start + 600000)?.overdue, true);
  const latePayment = {
    ...preorder,
    payment_confirmed_at: "2026-12-22 05:58:00.000",
  };
  const end = Date.parse("2026-12-22T06:00:00Z");
  assert.equal(kitchenResponse(latePayment, end - 1)?.alert, null);
  assert.equal(kitchenResponse(latePayment, end)?.alert, "COOK_OVERDUE");
  assert.equal(
    kitchenResponse({ ...preorder, scheduled_opens_at: null }, end),
    null,
  );
  assert.equal(
    kitchenResponse(
      { ...preorder, kitchen_alert: "COOK_OVERDUE", prep_minutes: 0 },
      start + 600000,
    )?.overdue,
    true,
  );
});
test("Bán kính địa lý phân biệt đúng phía trong và phía ngoài 5km", () => {
  const p = { lat: 10.7817, lng: 106.6809 };
  assert.ok(haversine(p, { lat: 10.7917, lng: 106.6809 }) < 5);
  assert.ok(haversine(p, { lat: 10.8417, lng: 106.6809 }) > 5);
  assert.equal(haversine(p, p), 0);
});
test("Quẩy đêm qua ngày giữ đúng hạn theo giờ Việt Nam", () => {
  assert.equal(
    cutoffAt("2026-10-03", "01:00", 1).toISOString(),
    "2026-10-03T18:00:00.000Z",
  );
  assert.equal(serviceDate(new Date("2026-10-03T17:30:00Z")), "2026-10-04");
});
test("Tắt chiến dịch hoặc giá sale không hợp lệ luôn trả giá gốc", () => {
  assert.equal(effectivePrice(50000, 40000, true), 40000);
  assert.equal(effectivePrice(50000, 40000, false), 50000);
  assert.equal(effectivePrice(50000, 60000, true), 50000);
});
