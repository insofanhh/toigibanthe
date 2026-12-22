import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { rows, exec, pool, sqlDate } from "../src/lib/db";
import { chefWorkOrders, updateChefStock } from "../src/lib/chef-workspace";
import { orderTiming } from "../src/lib/order-timing";
import { type Actor, serviceDate } from "../src/lib/domain";
const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "chef_workspace_" + randomUUID().replaceAll("-", "");
const setup = await mysql.createConnection({
  host: original.hostname,
  port: Number(original.port),
  user: decodeURIComponent(original.username),
  password: decodeURIComponent(original.password),
  multipleStatements: true,
});
const fixture = new URL(original);
fixture.pathname = "/" + name;
process.env.DATABASE_URL = fixture.href;
const chef = {
  id: randomUUID(),
  role: "chef",
  name: "Chef fixture",
  email: "chef@fixture.local",
  phone: "0900000000",
  active: 1,
} as Actor;
const owner = randomUUID(),
  buyer = randomUUID(),
  product = randomUUID(),
  now = new Date(),
  day = serviceDate();
const at = (ms: number) => sqlDate(new Date(now.getTime() + ms));
async function order(
  status: string,
  kind = "regular",
  automatic = true,
): Promise<string> {
  const id = randomUUID(),
    code = randomUUID().replaceAll("-", "").slice(0, 10);
  await exec(
    `INSERT INTO orders (id,code,user_id,chef_id,meal_id,status,payment_status,subtotal,delivery_fee,total,recipient,phone,address,lat,lng,chef_lat,chef_lng,distance_km,bank_bin,bank_name,account_no,account_name,transfer_content,idempotency_key,expires_at,created_at,updated_at,payment_confirmed_at,route_duration_seconds)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      code,
      buyer,
      owner,
      "lunch",
      status,
      status === "PLACED" ? "PENDING" : "PAID_AUTO",
      50000,
      10000,
      60000,
      "Khách_100%",
      "0900000000",
      "Address",
      10,
      106,
      10,
      106,
      0,
      "970436",
      "Vietcombank",
      "000000",
      "TEST",
      "TGBD" + code,
      randomUUID(),
      at(3600000),
      at(-3600000),
      at(-1800000),
      status === "PLACED" ? null : at(-3000000),
      900,
    ],
  );
  await exec("INSERT INTO sepay_order_settings VALUES (?,?)", [id, automatic]);
  await exec("INSERT INTO order_items VALUES (?,?,?,?,?,?,?,?)", [
    randomUUID(),
    id,
    "menu",
    product,
    "Món",
    "/icon.svg",
    50000,
    1,
  ]);
  if (kind !== "regular") {
    const start = kind === "future" ? at(3600000) : at(600000),
      end = kind === "future" ? at(7200000) : at(4200000);
    await exec(
      "INSERT INTO order_delivery (order_id,schedule_id,slot_id,service_date,was_preorder,opens_at,cancel_before,starts_at,ends_at) VALUES (?,'fixture','fixture',?,1,?,?,?,?)",
      [id, day, at(-7200000), at(-7200000), start, end],
    );
  }
  return id;
}
try {
  await setup.query(
    "CREATE DATABASE " +
      name +
      " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
  );
  await setup.query("USE " + name);
  for (const file of (await readdir(new URL("../database/", import.meta.url)))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await setup.query(
      await readFile(new URL("../database/" + file, import.meta.url), "utf8"),
    );
  await exec(
    "INSERT INTO users (id,name,email,password_hash,role,created_at) VALUES (?,?,?,?,?,?)",
    [chef.id, chef.name, chef.email, "fixture", "chef", sqlDate()],
  );
  await exec(
    "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [
      owner,
      chef.id,
      "Chef",
      "Bio",
      "Address",
      "Area",
      10,
      106,
      "approved",
      sqlDate(),
    ],
  );
  await exec(
    "INSERT INTO products (id,chef_id,name,description,price,prep_minutes,image_url,created_at) VALUES (?,?,?,?,?,?,?,?)",
    [product, owner, "Món", "Fixture", 50000, 25, "/icon.svg", sqlDate()],
  );
  const ready = await order("ACCEPTED"),
    future = await order("ACCEPTED", "future"),
    due = await order("ACCEPTED", "due"),
    manual = await order("PLACED", "regular", false),
    unpaid = await order("PLACED"),
    delivered = await order("DELIVERED"),
    cancelled = await order("CANCELLED");
  for (let i = 0; i < 125; i++) await order("COMPLETED");
  let result = await chefWorkOrders(chef, new URLSearchParams());
  assert.equal(result.counts.needs, 3);
  assert.deepEqual(
    new Set(result.orders.map((o) => o.id)),
    new Set([ready, due, manual]),
  );
  assert.equal(result.counts.preorder, 2);
  assert(result.nextBoundary);
  const upcoming = await chefWorkOrders(
    chef,
    new URLSearchParams({ filter: "preorder" }),
  );
  assert.equal(upcoming.total, 2);
  for (const o of upcoming.orders) {
    const expected = orderTiming(o)!;
    assert.equal(
      new Date(o.cook_at.replace(" ", "T") + "Z").getTime(),
      expected.PREPARING,
    );
    assert.equal(
      new Date(o.dispatch_at.replace(" ", "T") + "Z").getTime(),
      expected.DELIVERING,
    );
  }
  const hist = await chefWorkOrders(
    chef,
    new URLSearchParams({ filter: "history", page: "7" }),
  );
  assert.equal(hist.total, 127);
  assert.equal(hist.orders.length, 7);
  assert.equal(result.revenue.count, 125);
  assert.equal(result.revenue.total, 7500000);
  assert.equal(
    (
      await chefWorkOrders(
        chef,
        new URLSearchParams({ filter: "completed", date: day }),
      )
    ).total,
    125,
  );
  const escaped = await chefWorkOrders(
    chef,
    new URLSearchParams({ filter: "all", q: "_100%" }),
  );
  assert.equal(escaped.total, 132);
  assert.equal(
    (
      await chefWorkOrders(
        chef,
        new URLSearchParams({ filter: "all", date: day }),
      )
    ).total,
    132,
  );
  assert.equal(
    await chefWorkOrders({ ...chef, id: buyer }, new URLSearchParams()).catch(
      () => null,
    ),
    null,
  );
  assert(
    !result.orders.some((o) =>
      [future, unpaid, delivered, cancelled].includes(o.id),
    ),
  );
  await exec("INSERT INTO order_events VALUES (?,?,?,?,?,?)", [
    randomUUID(),
    future,
    buyer,
    "EARLY_ALLOWED",
    "",
    sqlDate(),
  ]);
  result = await chefWorkOrders(chef, new URLSearchParams());
  assert.equal(result.counts.needs, 4);
  const refundId=randomUUID();
  await exec("INSERT INTO payment_exceptions VALUES (?,?,?,?,?,?,?,?)",[refundId,cancelled,buyer,"REFUND",60000,"Hoàn tiền","OPEN",sqlDate()]);
  await exec("INSERT INTO payment_request_details (exception_id,order_id,contact_phone) VALUES (?,?,?)",[refundId,cancelled,"0900000000"]);
  const refunds=await chefWorkOrders(chef,new URLSearchParams({filter:"refunds"}));
  assert.equal(refunds.refunds.length,1);assert.equal(refunds.orders[0].id,cancelled);assert.equal(refunds.orders[0].payment_request_status,"OPEN");
  const session = randomUUID(),
    menu = randomUUID();
  await exec("INSERT INTO kitchen_sessions VALUES (?,?,?,?,?)", [
    session,
    owner,
    day,
    1,
    sqlDate(),
  ]);
  await exec("INSERT INTO daily_menu VALUES (?,?,?,?,?,?,?,?,?)", [
    menu,
    session,
    product,
    "lunch",
    at(10800000),
    5,
    null,
    null,
    1,
  ]);
  await updateChefStock(chef, { id: menu, expectedStock: 5, stock: 0 });
  await assert.rejects(
    () => updateChefStock(chef, { id: menu, expectedStock: 5, stock: 8 }),
    /vừa thay đổi/,
  );
  assert.equal(
    (await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [menu]))[0]
      .stock,
    0,
  );
  await updateChefStock(chef, { id: menu, expectedStock: 0, stock: 8 });
  assert.equal(
    (await rows<any>("SELECT stock FROM daily_menu WHERE id=?", [menu]))[0]
      .stock,
    8,
  );
  await assert.rejects(() =>
    updateChefStock(
      { ...chef, id: buyer },
      { id: menu, expectedStock: 8, stock: 0 },
    ),
  );
  console.log(
    "PASS chef workspace: timing parity, readiness/payment/early-consent, counts and paging beyond 100, literal search/date/ownership, completion-day revenue, optimistic stock updates.",
  );
} finally {
  await pool().end();
  await setup.query("DROP DATABASE IF EXISTS " + name);
  await setup.end();
}
