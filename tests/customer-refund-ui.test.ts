import assert from "node:assert/strict";
import test from "node:test";
import {
  canConfirmRefund,
  customerRefundGroup,
  customerRefundState,
  mergeCustomerRefunds,
  partialRefundValid,
  refundVersion,
  type RefundEntry,
} from "../src/lib/customer-refund-ui";
const entry = (extra: Partial<RefundEntry> = {}): RefundEntry => ({
  id: "case",
  order_id: "order",
  code: "ABC123",
  chef_name: "Bếp QA",
  amount: 74000,
  kind: "REFUND",
  status: "OPEN",
  created_at: "2026-12-23 01:00:00.000",
  receipt_eligible: 1,
  receipt_response: "UNKNOWN",
  case_version: 1,
  amount_version: 1,
  ...extra,
});
test("R03 · evidence awaiting receipt is actionable and has a single primary state", () => {
  const v = entry({
    status: "REVIEW",
    resolution_type: "REFUNDED",
    evidence_asset_id: "proof",
  });
  assert.equal(customerRefundGroup(v), "confirm");
  assert.equal(customerRefundState(v).label, "Cần xác nhận");
  assert.ok(canConfirmRefund(v));
});
test("R08/09 · approval and money actually received remain distinct", () => {
  const v = entry({ status: "REFUNDED" });
  assert.equal(customerRefundGroup(v), "history");
  assert.equal(customerRefundState(v).description, "Hệ thống đã duyệt hồ sơ.");
  assert.ok(!customerRefundState(v).description.includes("nhận đủ"));
  const full = entry({ receipt_response: "FULL" });
  assert.equal(customerRefundState(full).label, "Chờ chứng từ");
  assert.equal(canConfirmRefund(full), false);
  assert.equal(
    customerRefundState({ ...full, status: "REVIEW" }).label,
    "Chờ hệ thống duyệt",
  );
});
test("R10/12 · disputes and ineligible cases cannot show receipt confirmation", () => {
  const v = entry({ disputed: 1, status: "REFUNDED" });
  assert.equal(customerRefundGroup(v), "active");
  assert.equal(customerRefundState(v).label, "Đang kiểm tra lại");
  assert.equal(canConfirmRefund(v), false);
  assert.equal(canConfirmRefund(entry({ receipt_eligible: 0 })), false);
  assert.equal(canConfirmRefund(entry({ refund_tracking_enabled: 0 })), false);
});
test("R04/05 · partial refund requires a positive integer below the expected amount", () => {
  for (const amount of [
    "",
    " ",
    "0",
    "-1",
    "74000",
    "75000",
    "1.5",
    "NaN",
    "Infinity",
  ])
    assert.equal(partialRefundValid(amount, 74000), false, amount);
  assert.equal(partialRefundValid("20000", 74000), true);
  assert.match(
    customerRefundState(
      entry({ receipt_response: "PARTIAL", received_amount: 20000 }),
    ).received,
    /20\.000.*54\.000/,
  );
  assert.equal(
    customerRefundState(entry({ receipt_response: "NOT_RECEIVED" })).received,
    "Bạn báo chưa nhận tiền.",
  );
});
test("R06 · versions detect amount changes even before the version counter advances", () => {
  const v = entry();
  for (const extra of [
    { amount: 75000 },
    { case_version: 2 },
    { amount_version: 2 },
    { disputed: 1 },
    { receipt_response: "FULL" },
  ])
    assert.notEqual(refundVersion(v), refundVersion({ ...v, ...extra }));
});
test("R14/15 · latest case replaces stale data, moves group and retains stable ordering", () => {
  const a = entry({ id: "a" }),
    b = entry({ id: "b", created_at: "2026-12-23 02:00:00.000" });
  assert.deepEqual(
    mergeCustomerRefunds([a, b, { ...a, status: "REFUNDED" }], "active").map(
      (v) => v.id,
    ),
    ["b"],
  );
  assert.deepEqual(
    mergeCustomerRefunds([a, b, a], "active").map((v) => v.id),
    ["b", "a"],
  );
});
