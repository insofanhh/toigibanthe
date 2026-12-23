import assert from "node:assert/strict";
import { randomUUID, createHash, createECDH } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import webpush from "web-push";
import { rows, exec, pool, sqlDate, transaction } from "../src/lib/db";
import {
  notify,
  notificationList,
  notificationCounts,
  readNotification,
  readAllNotifications,
  authorizeInbox,
} from "../src/lib/notifications";
import { notificationDestination } from "../src/lib/notification-domain";
import {
  savePushSubscription,
  processPushQueue,
  pushDeviceStatus,
} from "../src/lib/push";
import { queueBroadcast, processBroadcasts } from "../src/lib/jobs";
import type { Actor } from "../src/lib/domain";

const original = new URL(process.env.DATABASE_URL!);
assert.equal(original.hostname, "127.0.0.1");
assert.equal(original.port, process.env.TEST_MYSQL_PORT || "3307");
const name = "notification_scopes_" + randomUUID().replaceAll("-", "");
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
const a = randomUUID(),
  b = randomUUID(),
  buyer = randomUUID(),
  admin = randomUUID(),
  chefA = randomUUID(),
  chefB = randomUUID(),
  ownOrder = randomUUID(),
  boughtOrder = randomUUID();
let checks = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  checks++;
}
const now = sqlDate();
const user = {
  id: a,
  name: "Chef A",
  email: "a@fixture.test",
  role: "chef",
  active: 1,
  phone: "0900000000",
} as Actor;
async function makeOrder(id: string, userId: string, chefId: string) {
  await exec("INSERT INTO orders SET ?", [
    {
      id,
      code: id.slice(0, 10),
      user_id: userId,
      chef_id: chefId,
      meal_id: "lunch",
      status: "ACCEPTED",
      payment_status: "PAID_AUTO",
      subtotal: 50000,
      delivery_fee: 0,
      total: 50000,
      recipient: "Khách",
      phone: "0900000000",
      address: "Address",
      lat: 10,
      lng: 106,
      chef_lat: 10,
      chef_lng: 106,
      distance_km: 0,
      bank_bin: "970436",
      bank_name: "VCB",
      account_no: "123",
      account_name: "TEST",
      transfer_content: "TGBD" + id.slice(0, 10),
      idempotency_key: randomUUID(),
      expires_at: sqlDate(new Date(Date.now() + 3600000)),
      created_at: now,
      updated_at: now,
    },
  ]);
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
  for (const [id, role] of [
    [a, "chef"],
    [b, "chef"],
    [buyer, "user"],
    [admin, "admin"],
  ])
    await exec(
      "INSERT INTO users (id,name,email,password_hash,role,created_at) VALUES (?,?,?,?,?,?)",
      [id, role, id + "@fixture.test", "fixture", role, now],
    );
  for (const [id, owner] of [
    [chefA, a],
    [chefB, b],
  ])
    await exec(
      "INSERT INTO chefs (id,user_id,name,bio,address,area,lat,lng,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        owner,
        "Bếp " + id.slice(0, 4),
        "",
        "Address",
        "Area",
        10,
        106,
        "approved",
        now,
      ],
    );
  await makeOrder(ownOrder, buyer, chefA);
  await makeOrder(boughtOrder, a, chefB);
  const chefNotice = await transaction((db) =>
    notify(
      db,
      a,
      "order",
      "Đơn mới",
      "Khách đặt tại bếp A",
      "/orders/" + ownOrder,
      { eventType: "ORDER_PAID" },
    ),
  );
  const customerNotice = await transaction((db) =>
    notify(
      db,
      a,
      "order",
      "Bếp đã nhận",
      "A mua tại B",
      "/orders/" + boughtOrder,
      { eventType: "ORDER_PAID" },
    ),
  );
  const refund = await transaction((db) =>
    notify(
      db,
      a,
      "order",
      "Yêu cầu hoàn tiền",
      "Cần xử lý",
      "/orders/" + ownOrder,
      { eventType: "REFUND_REQUEST" },
    ),
  );
  const shared = await transaction((db) =>
    notify(db, a, "news", "Bảo trì", "Tin chung", "/notifications", {
      scope: "shared",
      eventType: "ANNOUNCEMENT",
    }),
  );
  let counts = await notificationCounts(a);
  check(
    counts.customer.total === 2 && counts.chef.total === 3,
    "Independent counts and shared announcement",
  );
  const cs = await notificationList(a, "customer", "order"),
    ch = await notificationList(a, "chef", "order");
  check(
    cs.notifications.length === 1 && cs.notifications[0].id === customerNotice,
    "Chef's purchase belongs to customer inbox",
  );
  check(
    ch.notifications.length === 1 && ch.notifications[0].id === chefNotice,
    "Sold order belongs to chef inbox",
  );
  check(
    ch.notifications[0].href === "/chef?tab=orders&order=" + ownOrder,
    "Chef deep link preserves workspace",
  );
  check(
    (await notificationList(a, "chef", "reconciliation")).notifications[0]
      .id === refund,
    "Refund has separate operational tab",
  );
  await readAllNotifications(a, "customer", "order");
  counts = await notificationCounts(a);
  check(
    counts.customer.order === 0 && counts.chef.order === 1,
    "Customer read-all does not read chef-only notification",
  );
  await Promise.all([
    readNotification(a, chefNotice),
    readNotification(a, chefNotice),
  ]);
  counts = await notificationCounts(a);
  check(
    counts.chef.order === 0 && counts.chef.reconciliation === 1,
    "Duplicate reads decrement once",
  );
  const readEvents = await rows<any>(
    "SELECT id FROM realtime_outbox WHERE user_id=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.type'))='notification-read'",
    [a],
  );
  check(
    readEvents.length === 2,
    "Read broadcast occurs only when single notification changes",
  );
  await readNotification(a, shared);
  counts = await notificationCounts(a);
  check(
    counts.customer.news === 0 && counts.chef.system === 0,
    "Shared read state synchronizes both inboxes",
  );
  await assert.rejects(() => readNotification(b, refund));
  checks++;
  await assert.rejects(() =>
    authorizeInbox({ id: buyer, role: "user" }, "chef"),
  );
  checks++;
  await assert.rejects(() => authorizeInbox(user, "admin"));
  checks++;
  await authorizeInbox(user, "chef");
  checks++;
  await assert.rejects(() => authorizeInbox({ ...user, role: "user" }, "chef"));
  checks++;
  await exec("UPDATE chefs SET status='suspended' WHERE id=?", [chefA]);
  await assert.rejects(() => authorizeInbox(user, "chef"));
  checks++;
  await exec("UPDATE chefs SET status='approved' WHERE id=?", [chefA]);
  // Legacy data has no metadata. Classification must follow ownership and preserve read flags.
  const legacyChef = randomUUID(),
    legacyBuyer = randomUUID(),
    legacyUnknown = randomUUID();
  for (const [id, href, read] of [
    [legacyChef, "/orders/" + ownOrder, 0],
    [legacyBuyer, "/orders/" + boughtOrder, 1],
    [legacyUnknown, "/notifications", 0],
  ])
    await exec("INSERT INTO notifications VALUES (?,?,?,?,?,?,?,?)", [
      id,
      a,
      "order",
      "Thông báo cũ",
      "Lịch sử",
      href,
      read,
      now,
    ]);
  check(
    (await notificationList(a, "chef", "order")).notifications.some(
      (n) => n.id === legacyChef,
    ),
    "Legacy chef order classified",
  );
  check(
    (await notificationList(a, "customer", "order")).notifications.some(
      (n) => n.id === legacyBuyer && n.is_read,
    ),
    "Legacy customer read flag preserved",
  );
  check(
    (await notificationList(a, "customer", "order")).notifications.some(
      (n) => n.id === legacyUnknown,
    ) &&
      (await notificationList(a, "chef", "order")).notifications.some(
        (n) => n.id === legacyUnknown,
      ),
    "Unknown legacy retained in shared history",
  );
  const applicationId = randomUUID();
  await exec("INSERT INTO notifications VALUES (?,?,?,?,?,?,?,?)", [
    applicationId,
    a,
    "system",
    "Hồ sơ bếp cập nhật",
    "Hồ sơ cũ",
    "/chef",
    0,
    now,
  ]);
  check(
    (await notificationList(a, "customer", "news")).notifications.some(
      (n) => n.id === applicationId,
    ),
    "Legacy application result remains personal news",
  );
  const beforeMigration = await notificationCounts(a);
  const [beforeOutbox] = await rows<any>(
    "SELECT COUNT(*) n FROM realtime_outbox",
  );
  const migration = await readFile(
    new URL("../database/018_notification_scopes.sql", import.meta.url),
    "utf8",
  );
  await setup.query(migration);
  await setup.query(migration);
  const contexts = await rows<any>(
    "SELECT notification_id,scope FROM notification_context WHERE notification_id IN (?)",
    [[legacyChef, legacyBuyer, legacyUnknown, applicationId]],
  );
  check(
    contexts.find((n) => n.notification_id === legacyChef)?.scope === "chef" &&
      contexts.find((n) => n.notification_id === legacyBuyer)?.scope ===
        "customer" &&
      contexts.find((n) => n.notification_id === legacyUnknown)?.scope ===
        "shared" &&
      contexts.find((n) => n.notification_id === applicationId)?.scope ===
        "customer",
    "Migration classifies legacy ownership and application results",
  );
  assert.deepEqual(await notificationCounts(a), beforeMigration);
  checks++;
  const [afterOutbox] = await rows<any>(
    "SELECT COUNT(*) n FROM realtime_outbox",
  );
  check(
    beforeOutbox.n === afterOutbox.n,
    "Repeat migration preserves read flags and emits no new events",
  );
  const allIds: string[] = [];
  for (let i = 0; i < 105; i++)
    allIds.push(
      await transaction((db) =>
        notify(db, a, "promotion", "Ưu đãi " + i, "Voucher mới", "/offers", {
          scope: "customer",
        }),
      ),
    );
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const p = await notificationList(a, "customer", "promotion", cursor);
    check(p.notifications.length <= 20, "Page limit20");
    ids.push(...p.notifications.map((n) => n.id));
    cursor = p.nextCursor || undefined;
  } while (cursor);
  check(
    ids.length === 105 && new Set(ids).size === 105,
    "105 tied timestamps paginate without duplicates or omissions",
  );
  const old = await notificationList(
    a,
    "customer",
    "promotion",
    undefined,
    ids.at(-1),
  );
  check(
    old.opened?.id === ids.at(-1),
    "Push opens old notification beyond first page",
  );
  await transaction((db) =>
    queueBroadcast(
      db,
      "user",
      "news",
      "Khách hàng",
      "Dành cho người mua",
      "/notifications",
    ),
  );
  await transaction((db) =>
    queueBroadcast(
      db,
      "chef",
      "promotion",
      "Chef sale",
      "Dành cho bếp",
      "/chef?tab=menu",
    ),
  );
  await processBroadcasts();
  check(
    (await notificationList(a, "customer", "news")).notifications.some(
      (n) => n.title === "Khách hàng",
    ),
    "Chef receives customer broadcast in personal inbox",
  );
  check(
    (await notificationList(a, "chef", "system")).notifications.some(
      (n) => n.title === "Chef sale",
    ),
    "Chef campaign belongs to system tab",
  );

  const vapid = webpush.generateVAPIDKeys();
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "https://fixture.test",
  });
  const session = createHash("sha256").update(randomUUID()).digest("hex");
  await exec("INSERT INTO sessions VALUES (?,?,?)", [
    session,
    a,
    sqlDate(new Date(Date.now() + 86400000)),
  ]);
  const ec = createECDH("prime256v1");
  ec.generateKeys();
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(),
    keys: {
      p256dh: ec.getPublicKey().toString("base64url"),
      auth: Buffer.alloc(16, 1).toString("base64url"),
    },
  };
  await savePushSubscription(user, session, {
    subscription,
    preferences: {
      orders: false,
      news: false,
      promotions: false,
      chef_orders: true,
      chef_payments: false,
      chef_refunds: true,
      chef_system: false,
    },
  });
  const muted = await transaction((db) =>
    notify(db, a, "order", "Muted personal", "Muted", "/orders/" + boughtOrder),
  );
  const mutedPaid = await transaction((db) =>
    notify(db, a, "order", "Muted chef paid", "Muted", "/orders/" + ownOrder, {
      eventType: "ORDER_PAID",
    }),
  );
  const pushed = await transaction((db) =>
    notify(db, a, "order", "Chef work", "New order", "/orders/" + ownOrder),
  );
  const pushedRefund = await transaction((db) =>
    notify(db, a, "order", "Chef refund", "Refund", "/orders/" + ownOrder, {
      eventType: "REFUND_REQUEST",
    }),
  );
  const phone = (legacy: boolean) =>
    transaction((db) =>
      notify(
        db,
        a,
        legacy ? "order" : "system",
        "Bổ sung số liên hệ bếp",
        "Cập nhật số điện thoại",
        "/me/settings",
        {
          scope: "chef",
          orderId: ownOrder,
          eventType: legacy ? "REFUND_WARNING" : "CHEF_PHONE_REMINDER",
        },
      ),
    );
  const beforePhone = await notificationCounts(a);
  const oldPhone = await phone(true);
  const newPhone = await phone(false);
  const warning = await transaction((db) =>
    notify(
      db,
      a,
      "order",
      "Cảnh báo xử lý hoàn tiền",
      "Refund",
      "/orders/" + ownOrder,
      {
        scope: "chef",
        eventType: "REFUND_WARNING",
      },
    ),
  );
  const system = await notificationList(
    a,
    "chef",
    "system",
    undefined,
    oldPhone,
  );
  check(
    [oldPhone, newPhone].every((id) =>
      system.notifications.some(
        (n) =>
          n.id === id &&
          n.group === "system" &&
          n.category === "system" &&
          n.event_type === "CHEF_PHONE_REMINDER" &&
          n.href === "/me/settings" &&
          !n.is_read,
      ),
    ) &&
      system.opened?.group === "system" &&
      system.opened.id === oldPhone,
    "Both existing and new phone reminders open in chef system",
  );
  check(
    system.unreadCounts.system === beforePhone.chef.system + 2 &&
      system.unreadCounts.order === beforePhone.chef.order &&
      system.unreadCounts.reconciliation ===
        beforePhone.chef.reconciliation + 1 &&
      (await notificationCounts(a)).customer.total ===
        beforePhone.customer.total,
    "Phone reminders only increment chef system, real refund warning increments reconciliation",
  );
  const reconciliation = await notificationList(a, "chef", "reconciliation");
  check(
    reconciliation.notifications.some((n) => n.id === warning) &&
      !reconciliation.notifications.some((n) =>
        [oldPhone, newPhone].includes(n.id),
      ),
    "Only genuine warnings stay in reconciliation",
  );
  const queued = await rows<any>("SELECT notification_id FROM push_deliveries");
  check(
    !queued.some((n) => [oldPhone, newPhone].includes(n.notification_id)) &&
      queued.some((n) => n.notification_id === warning),
    "Muted chef system blocks phone push without muting refund warnings",
  );
  const afterSystem = await readAllNotifications(a, "chef", "system");
  check(
    afterSystem.scopedCounts.chef.system === 0 &&
      afterSystem.scopedCounts.chef.reconciliation ===
        system.unreadCounts.reconciliation &&
      (await notificationList(a, "chef", "system", undefined, oldPhone)).opened
        ?.is_read === 1,
    "Reading system clears old phone reminders and preserves unread refunds",
  );
  check(
    !queued.some(
      (n) => n.notification_id === muted || n.notification_id === mutedPaid,
    ),
    "Separate push preferences exclude personal and chef payment",
  );
  check(
    queued.some((n) => n.notification_id === pushed) &&
      queued.some((n) => n.notification_id === pushedRefund),
    "Chef work and refund push enabled",
  );
  await savePushSubscription(user, session, {
    subscription,
    preferenceScope: "customer",
    preferences: { orders: true, news: true, promotions: true },
  });
  let prefs = (
    await pushDeviceStatus(a, session, { endpoint: subscription.endpoint })
  ).preferences;
  check(
    prefs.orders && !prefs.chef_payments && !prefs.chef_system,
    "Editing customer preferences preserves chef preferences",
  );
  await savePushSubscription(user, session, {
    subscription,
    preferenceScope: "chef",
    preferences: {
      orders: false,
      news: false,
      promotions: false,
      chef_orders: true,
      chef_payments: false,
      chef_system: true,
    },
  });
  prefs = (
    await pushDeviceStatus(a, session, { endpoint: subscription.endpoint })
  ).preferences;
  check(
    prefs.orders && prefs.news && prefs.promotions && prefs.chef_system,
    "Editing chef preferences preserves customer preferences",
  );
  const sharedPush = await transaction((db) =>
    notify(db, a, "news", "System", "Announcement", "/notifications", {
      scope: "shared",
    }),
  );
  const enabledPhone = await phone(false);
  check(
    (
      await rows<any>(
        "SELECT id FROM push_deliveries WHERE notification_id=?",
        [sharedPush],
      )
    ).length === 1,
    "Shared event has one push per device",
  );
  const payloads: any[] = [];
  await processPushQueue({
    send: async (_sub, payload) => {
      payloads.push(JSON.parse(payload!));
      return {};
    },
  });
  const chefPayload = payloads.find((p) => p.id === pushedRefund);
  check(
    payloads.some(
      (p) =>
        p.id === enabledPhone &&
        p.scope === "chef" &&
        p.eventType === "CHEF_PHONE_REMINDER" &&
        p.href === "/me/settings",
    ),
    "Enabled chef system delivers phone push to personal settings",
  );
  check(
    chefPayload?.scope === "chef" &&
      chefPayload.eventType === "REFUND_REQUEST" &&
      chefPayload.href === "/chef?tab=orders&order=" + ownOrder,
    "Push carries role, event and chef destination",
  );
  const outbox = await rows<any>(
    "SELECT payload FROM realtime_outbox WHERE user_id=?",
    [a],
  );
  check(
    outbox
      .map((n) =>
        typeof n.payload === "string" ? JSON.parse(n.payload) : n.payload,
      )
      .some((n) => n.id === customerNotice && n.scope === "customer"),
    "WebSocket payload includes customer scope",
  );
  check(
    outbox
      .map((n) =>
        typeof n.payload === "string" ? JSON.parse(n.payload) : n.payload,
      )
      .some((n) => n.id === chefNotice && n.scope === "chef"),
    "WebSocket payload includes chef scope",
  );
  check(
    notificationDestination({ scope: "chef", href: "//evil.test" }) ===
      "/chef/notifications",
    "Safe notification destination",
  );
  console.log("PASS notification scopes integration · " + checks + " checks");
} finally {
  await pool().end();
  await setup.query("DROP DATABASE IF EXISTS " + name);
  await setup.end();
}
