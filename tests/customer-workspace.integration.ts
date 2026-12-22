import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { rows, exec, pool, sqlDate } from "../src/lib/db";
import { customerOrders } from "../src/lib/customer-orders";
import { feed, availableFavoriteIds } from "../src/lib/catalog";
import { orderTiming } from "../src/lib/order-timing";
import { type Actor, serviceDate } from "../src/lib/domain";
const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "customer_workspace_" + randomUUID().replaceAll("-", "");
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
  await exec("UPDATE order_delivery SET opens_at=? WHERE order_id=?", [
    at(1800000),
    future,
  ]);
  const customer = { ...chef, id: buyer, role: "user" as const };
  let r = await customerOrders(customer, new URLSearchParams());
  assert.equal(r.counts.current, 5);
  assert.equal(r.counts.preorder, 1);
  assert.equal(r.counts.history, 126);
  assert(r.orders.some((o) => o.id === unpaid));
  assert(r.orders.some((o) => o.id === delivered));
  assert(!r.orders.some((o) => o.id === future));
  r = await customerOrders(
    customer,
    new URLSearchParams({ tab: "history", page: "7" }),
  );
  assert.equal(r.total, 126);
  assert.equal(r.orders.length, 6);
  r = await customerOrders(
    { ...customer, id: randomUUID() },
    new URLSearchParams(),
  );
  assert.equal(r.total, 0);
  await exec(
    "UPDATE orders SET status='CANCELLED' WHERE user_id=? AND status NOT IN ('COMPLETED','CANCELLED')",
    [buyer],
  );
  assert.equal(
    (await customerOrders(customer, new URLSearchParams())).counts.history,
    132,
  );
  await exec(
    "INSERT INTO meal_settings VALUES ('lunch','Bữa trưa','23:59',1,1) ON DUPLICATE KEY UPDATE cutoff_time='23:59',day_offset=1",
  );
  const session = randomUUID();
  await exec("INSERT INTO kitchen_sessions VALUES (?,?,?,?,?)", [
    session,
    owner,
    day,
    1,
    sqlDate(),
  ]);
  for (let i = 0; i < 105; i++) {
    const id = "product-" + String(i).padStart(3, "0");
    await exec(
      "INSERT INTO products (id,chef_id,name,description,price,prep_minutes,image_url,rating,rating_count,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        owner,
        "Món " + i,
        "test",
        i === 104 ? 1000 : 50000 + i * 1000,
        25,
        "/icon.svg",
        i === 103 ? 5 : 3,
        20,
        sqlDate(),
      ],
    );
    await exec("INSERT INTO daily_menu VALUES (?,?,?,?,?,?,?,?,?)", [
      randomUUID(),
      session,
      id,
      "lunch",
      at(10800000),
      5,
      null,
      null,
      1,
    ]);
    await exec("INSERT INTO favorites VALUES (?,?,?)", [buyer, id, sqlDate()]);
  }
  const loc = { lat: 10, lng: 106, address: "Fixture" };
  const f = await feed(loc, { sort: "price", limit: 20, userId: buyer });
  assert.equal(f.dishes[0].id, "product-104");
  assert.equal(f.dishes[0].price, 1000);
  assert.equal(f.dishes.length, 20);
  const f2 = await feed(loc, {
    sort: "price",
    limit: 20,
    offset: 20,
    userId: buyer,
  });
  assert(!f2.dishes.some((d) => f.dishes.some((a) => a.id === d.id)));
  const rated = await feed(loc, { sort: "rating", limit: 20 });
  assert.equal(rated.dishes[0].id, "product-103");
  const cheap = await feed(loc, { maxPrice: 1500, limit: 20 });
  assert.deepEqual(
    cheap.dishes.map((d) => d.id),
    ["product-104"],
  );
  assert.equal(cheap.cursor, null);
  const availability = await availableFavoriteIds(buyer, loc);
  assert.equal(availability.length, 105);
  assert(availability.includes("product-104"));
  assert.equal((await availableFavoriteIds(randomUUID(), loc)).length, 0);
  assert.equal((await feed(loc, { receiving: "preorder" })).dishes.length, 0);
  await exec("UPDATE daily_menu SET stock=0 WHERE product_id='product-104'");
  assert(!(await availableFavoriteIds(buyer, loc)).includes("product-104"));
  console.log(
    "PASS customer queues, >100 history/ownership, global catalog sorting/filtering before pagination, favorite availability beyond 100 and stock changes.",
  );
} finally {
  await pool().end();
  await setup.query("DROP DATABASE IF EXISTS " + name);
  await setup.end();
}
