import { test } from "node:test";
import assert from "node:assert/strict";
import { selectedCartGroup, type CartLine } from "../src/lib/cart";
import {
  productOperation,
  productFilter,
  type ProductRow,
} from "../src/lib/admin-products-domain";

const cart = [
  { groupId: "now", dish: { menuId: "x" } },
  { groupId: "tomorrow", dish: { menuId: "y" } },
] as CartLine[];
test("removing the last line of the selected delivery requires an explicit new selection", () => {
  assert.equal(selectedCartGroup(cart, "now"), "now");
  assert.equal(
    selectedCartGroup(
      cart.filter((l) => l.groupId !== "now"),
      "now",
    ),
    null,
  );
  assert.equal(
    selectedCartGroup(
      cart.filter((l) => l.groupId !== "now"),
      "tomorrow",
    ),
    "tomorrow",
  );
});
test("one group can be preselected only when there is no explicit obsolete selection", () => {
  assert.equal(selectedCartGroup(cart, null), null);
  assert.equal(selectedCartGroup(cart.slice(0, 1), null), "now");
  assert.equal(selectedCartGroup([], null), null);
  assert.equal(selectedCartGroup(cart, "missing"), null);
});
test("deletion takes precedence over a stale active flag and cached selling menus", () => {
  const product = {
    id: "x",
    name: "Món X",
    chef_id: "chef",
    chef_name: "Bếp",
    ready: false,
    operation: "",
    alerts: [],
    deleted_at: "2026-12-22 10:00:00",
    active: 1,
    missing: 0,
    chef_status: "approved",
    owner_active: 1,
    bank_ready: 1,
  } as ProductRow;
  assert.equal(productOperation(product, [{ ready: true }]), "Món đã xóa");
  assert.equal(
    productOperation({ ...product, deleted_at: null, active: 0 }, []),
    "Món đã ẩn",
  );
  assert.equal(
    productOperation({ ...product, deleted_at: null, missing: 1 }, []),
    "Thiếu liên kết sản phẩm",
  );
});
test("admin filtering retains the distinct deleted status and rejects unknown states", () => {
  assert.equal(
    productFilter(new URLSearchParams({ status: "deleted" })).status,
    "deleted",
  );
  assert.equal(
    productFilter(new URLSearchParams({ status: "hidden" })).status,
    "hidden",
  );
  assert.throws(() =>
    productFilter(new URLSearchParams({ status: "restored" })),
  );
});
