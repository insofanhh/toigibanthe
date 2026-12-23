import {
  publicToppings,
  setMenuTopping,
  withToppings,
} from "@/lib/topping-store";
import {
  deleteChefProduct,
  assertProductNotDeleted,
  cartAvailability,
} from "@/lib/product-deletions";
import { ensureProductDeletionSchema } from "@/lib/product-deletion-schema";
import { customerOrders } from "@/lib/customer-orders";
import { saveMenus } from "@/lib/manage";
import { menuSaveSchema } from "@/lib/validation";
import { copyTomorrowMenu } from "@/lib/manage";
import { chefWorkOrders, updateChefStock } from "@/lib/chef-workspace";
import {
  adminPreorderOverview,
  chefSchedules,
  saveChefSchedule,
  preorderSettings,
  savePreorderSettings,
  processPreorderReminders,
} from "@/lib/preorders";
import { deliverySelectionSchema } from "@/lib/validation";
import { randomUUID, createHash } from "node:crypto";
import { googleAuth } from "@/lib/google-auth";
import { updateAccountAccess } from "@/lib/admin-user-access";
import { ensureUserAccountSchema } from "@/lib/user-account-schema";
import {
  updateUserProfile,
  softDeleteAccount,
  adminSoftDeleteAccount,
  adminRestoreAccount,
} from "@/lib/user-account";
import {
  sessionRevocationReason,
  ensureSessionRevocationSchema,
} from "@/lib/session-revocations";
import {
  changePassword,
  requestPasswordReset,
  resetPassword,
} from "@/lib/password-reset";
import { ensurePasswordResetSchema } from "@/lib/password-reset-schema";
import {
  chefApplicationAlerts,
  seeChefApplications,
  ensureChefApplicationAlertSchema,
  seeApprovedChefApplications,
} from "@/lib/admin-chef-application-alerts";
import {
  registrationAlerts,
  seeRegistrations,
} from "@/lib/admin-registration-alerts";
import { cookies } from "next/headers";
import { SignJWT } from "jose";
import { z } from "zod";
import { put, get } from "@vercel/blob";
import sharp from "sharp";
import { api, AppError } from "@/lib/http";
import { dispatchPushAfterResponse } from "@/lib/push-dispatch";
import { ensurePushSchema } from "@/lib/push-schema";
import {
  pushConfig,
  savePushSubscription,
  pushDeviceStatus,
  removePushSubscription,
  queuePushTest,
  processPushQueue,
} from "@/lib/push";
import {
  actor,
  requireRole,
  signIn,
  signUp,
  signOut,
  COOKIE,
  digest,
  createSession,
} from "@/lib/auth";
import {
  confirmEmailVerification,
  resendEmailVerification,
  verificationInfo,
} from "@/lib/email-verification";
import { rows, exec, transaction, sqlDate } from "@/lib/db";
import { feed, nearbyMapChefs, availableFavoriteIds } from "@/lib/catalog";
import { getHomePopupSettings, saveHomePopupSettings } from "@/lib/home-popups";
import {
  checkoutSchema,
  loginSchema,
  signupSchema,
  addressSchema,
  point,
} from "@/lib/validation";
import {
  createOrder,
  getOrder,
  listOrders,
  transition,
  expireOrders,
} from "@/lib/orders";
import {
  chefOverview,
  applyChef,
  saveBank,
  saveProduct,
  setKitchen,
  ownedChef,
  adminOverview,
  adminChefDetail,
  audit,
} from "@/lib/manage";
import { ensureNotificationSchema } from "@/lib/notification-schema";
import {
  notify,
  readNotification,
  unreadNotificationCounts,
  notificationCounts,
  notificationList,
  notificationReadStates,
  readAllNotifications,
  authorizeInbox,
} from "@/lib/notifications";
import {
  listPaymentRequests,
  submitPaymentRequest,
  submitPaymentResolution,
  reviewPaymentException,
  canReadPaymentEvidence,
} from "@/lib/payment-requests";
import { cutoffAt, serviceDate } from "@/lib/domain";
import { goong } from "@/lib/goong";
import { queueBroadcast, processBroadcasts } from "@/lib/jobs";
import {
  processRefundReminders,
  requestRefundHelp,
} from "@/lib/refund-reminders";
import { processDeliveryReminders } from "@/lib/delivery-reminders";
import {
  checkKitchenResponse,
  processKitchenReminders,
} from "@/lib/kitchen-reminders";
import { kitchenResponse } from "@/lib/order-timing";
import { quoteOrder } from "@/lib/quote";
import {
  saveKitchenSettings,
  savedDeliveryPricing,
} from "@/lib/delivery-pricing-store";
import { getReorderOptions } from "@/lib/reorder";
import { getProductReviews } from "@/lib/product-reviews";
import { getChefReviews } from "@/lib/chef-reviews";
import { sepayBanks, sepayQR } from "@/lib/sepay-qr";
import {
  adminAnalytics,
  mutateAnalytics,
  recordAnalyticsEvent,
  analyticsLive,
} from "@/lib/analytics";
import {
  adminUsersReport,
  adminUsersList,
  adminUserDetail,
} from "@/lib/admin-users";
import {
  adminChefAnalytics,
  adminChefDetailReport,
  saveChefThresholds,
  clearChefReports,
} from "@/lib/admin-chefs";
import {
  adminProductAnalytics,
  adminProductDetail,
  saveProductThresholds,
  clearProductReports,
} from "@/lib/admin-products";
import {
  adminOrderAnalytics,
  adminOrderDetail,
  saveOrderThresholds,
  clearOrderReports,
} from "@/lib/admin-orders";
import {
  generateWebhookKey,
  sepayConfig,
  saveSePayConfig,
} from "@/lib/sepay-config";
export const runtime = "nodejs";
async function authThrottle(req: Request, email: string) {
  const key = createHash("sha256")
    .update(email.toLowerCase())
    .digest("hex")
    .slice(0, 40);
  await transaction(async (db) => {
    await exec(
      "INSERT INTO platform_settings VALUES (?,?) ON DUPLICATE KEY UPDATE id=VALUES(id)",
      [
        `login:${key}`,
        JSON.stringify({ count: 0, until: Date.now() + 900000 }),
      ],
      db,
    );
    const r = (
      await rows<{ value: unknown }>(
        "SELECT value FROM platform_settings WHERE id=? FOR UPDATE",
        [`login:${key}`],
        db,
      )
    )[0];
    let v =
      typeof r.value === "string"
        ? JSON.parse(r.value)
        : (r.value as { count: number; until: number });
    if (v.until < Date.now()) v = { count: 0, until: Date.now() + 900000 };
    if (v.count >= 15)
      throw new AppError("Bạn đã thử quá nhiều lần. Thử lại sau 15 phút.", 429);
    v.count++;
    await exec(
      "UPDATE platform_settings SET value=? WHERE id=?",
      [JSON.stringify(v), `login:${key}`],
      db,
    );
  });
}
async function dispatch(req: Request) {
  const requestPath = new URL(req.url).pathname;
  if (requestPath === "/api/cart/availability" && req.method === "POST")
    return cartAvailability(await req.json());
  if (
    req.method === "DELETE" &&
    requestPath.startsWith("/api/chef/products") &&
    !/^\/api\/chef\/products\/[^/]+$/.test(requestPath)
  )
    throw new AppError("Không tìm thấy chức năng.", 404);
  const url = new URL(req.url),
    path = url.pathname.slice(5).split("/"),
    [section, action, id] = path,
    method = req.method;
  if (!["clock", "analytics"].includes(section))
    await ensureNotificationSchema();
  if (
    section === "menus" &&
    method === "GET" &&
    id === "toppings" &&
    path.length === 3
  )
    return publicToppings(z.string().min(1).max(36).parse(action));
  if (section === "clock" && method === "GET")
    return { serverNow: new Date().toISOString() };
  if (section === "analytics" && action === "events" && method === "POST") {
    if (Number(req.headers.get("content-length") || 0) > 4096)
      throw new AppError("Sự kiện quá lớn.", 413);
    return recordAnalyticsEvent(await req.json(), await actor(false));
  }
  if (section === "auth") {
    if (action === "google" && method === "GET") return googleAuth(req, id);
    if (action === "me" && method === "GET") {
      const user = await actor(false);
      const token = !user ? (await cookies()).get(COOKIE)?.value : null;
      const accountStatus =
        token && (await sessionRevocationReason(digest(token)))
          ? "deleted"
          : null;
      return {
        user,
        accountStatus,
        chef: user
          ? (
              await rows(
                "SELECT id,name,status,rejection_reason FROM chefs WHERE user_id=?",
                [user.id],
              )
            )[0] || null
          : null,
      };
    }
    if (action === "login" && method === "POST") {
      const input = loginSchema.parse(await req.json());
      await authThrottle(req, input.email);
      return { user: await signIn(input.email, input.password) };
    }
    if (action === "password-reset" && method === "POST") {
      if (id === "request") {
        const { email } = z
          .object({ email: z.email().max(190) })
          .parse(await req.json());
        await authThrottle(req, "password-reset");
        await authThrottle(req, email);
        return requestPasswordReset(email);
      }
      if (id === "confirm") {
        const input = z
          .object({
            token: z.string().max(100),
            newPassword: z.string().max(128),
            confirmPassword: z.string().max(128),
          })
          .parse(await req.json());
        await authThrottle(req, "password-reset-token");
        return resetPassword(
          input.token,
          input.newPassword,
          input.confirmPassword,
        );
      }
    }
    if (action === "register" && method === "POST") {
      const input = signupSchema.parse(await req.json());
      await authThrottle(req, "verification-register");
      await authThrottle(req, input.email);
      return signUp(input.name, input.email, input.password, input.next);
    }
    if (action === "verification" && method === "POST") {
      if (id === "resend") {
        const input = z
          .object({
            email: z.email().max(190),
            next: z.string().max(1000).default("/me"),
          })
          .parse(await req.json());
        await authThrottle(req, "verification-resend");
        await authThrottle(req, input.email);
        return resendEmailVerification(input.email, input.next);
      }
      const { token } = z
        .object({ token: z.string().max(100) })
        .parse(await req.json());
      await authThrottle(req, "verification-token");
      if (id === "info") return verificationInfo(token);
      if (id === "confirm") {
        const result = await confirmEmailVerification(token);
        await createSession(result.userId);
        return { ok: true, next: result.next };
      }
    }
    if (action === "logout" && method === "POST") {
      await signOut();
      return { ok: true };
    }
  }
  if (section === "push") {
    const user = (await actor())!;
    if (action === "config" && method === "GET") {
      const { configured, publicKey } = pushConfig();
      return { configured, publicKey };
    }
    if (method === "POST") {
      const sessionHash = digest((await cookies()).get(COOKIE)!.value);
      const input = await req.json();
      if (input?.userId !== user.id)
        throw new AppError("Tài khoản đã thay đổi. Hãy tải lại trang.", 409);
      if (action === "subscribe")
        return savePushSubscription(user, sessionHash, input);
      if (action === "status")
        return pushDeviceStatus(user.id, sessionHash, input);
      if (action === "unsubscribe")
        return removePushSubscription(user.id, sessionHash, input);
      if (action === "test") return queuePushTest(user.id, sessionHash, input);
    }
  }
  if (section === "home-popups" && method === "GET")
    return {
      settings: await getHomePopupSettings(),
      serverNow: new Date().toISOString(),
    };
  if (section === "catalog" && method === "GET") {
    if (action === "chefs-map") {
      if (
        !url.searchParams.get("lat")?.trim() ||
        !url.searchParams.get("lng")?.trim()
      )
        throw new AppError("Chọn vị trí giao hàng để xem bếp trên bản đồ.");
      const location = point.parse({
        lat: Number(url.searchParams.get("lat")),
        lng: Number(url.searchParams.get("lng")),
      });
      return nearbyMapChefs({ ...location, address: "" });
    }
    const user = await actor(false),
      lat = Number(url.searchParams.get("lat") || 10.7817),
      lng = Number(url.searchParams.get("lng") || 106.6809);
    point.parse({ lat, lng });
    return feed(
      { lat, lng, address: "" },
      {
        userId: user?.id,
        day: z
          .enum(["all", "today", "tomorrow"])
          .parse(url.searchParams.get("day") || "all"),
        productId: url.searchParams.get("product")?.slice(0, 36),
        chefId: url.searchParams.get("chef")?.slice(0, 36),
        meal: url.searchParams.get("meal") || undefined,
        search: url.searchParams.get("q")?.slice(0, 100),
        offset: z.coerce
          .number()
          .int()
          .min(0)
          .max(10000)
          .parse(url.searchParams.get("cursor") || 0),
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(100)
          .parse(url.searchParams.get("limit") || 60),
        sort: z
          .enum(["near", "rating", "price"])
          .parse(url.searchParams.get("sort") || "near"),
        maxPrice: url.searchParams.has("maxPrice")
          ? z.coerce
              .number()
              .int()
              .min(1)
              .max(10000000)
              .parse(url.searchParams.get("maxPrice"))
          : undefined,
        receiving: z
          .enum(["all", "regular", "preorder"])
          .parse(url.searchParams.get("receiving") || "all"),
        sale: url.searchParams.get("sale") === "true",
        favorite: url.searchParams.get("favorite") === "true",
      },
    );
  }
  if (section === "chefs" && method === "GET") {
    if (action && id === "reviews")
      return getChefReviews(
        z.string().min(1).max(36).parse(action),
        z
          .enum(["highest", "lowest", "recent"])
          .parse(url.searchParams.get("sort") || "highest"),
        z.coerce
          .number()
          .int()
          .min(0)
          .max(10000)
          .parse(url.searchParams.get("cursor") || 0),
      );
    const c = (
      await rows(
        'SELECT id,name,bio,area,avatar_url,cover_url,rating,rating_count,completed_orders FROM chefs WHERE id=? AND status="approved"',
        [action],
      )
    )[0];
    if (!c) throw new AppError("Bếp chưa hoạt động.", 404);
    return {
      chef: c,
    };
  }
  if (
    section === "products" &&
    action &&
    id === "reviews" &&
    method === "GET"
  ) {
    return getProductReviews(
      z.string().min(1).max(36).parse(action),
      z.coerce
        .number()
        .int()
        .min(0)
        .max(10000)
        .parse(url.searchParams.get("cursor") || 0),
    );
  }
  if (section === "banks" && method === "GET") return { banks: sepayBanks };
  if (section === "location" && method === "GET") {
    const mode = url.searchParams.get("mode");
    if (mode === "search")
      return goong("place/autocomplete", {
        input: z
          .string()
          .trim()
          .min(3)
          .max(500)
          .parse(url.searchParams.get("q")),
      });
    if (mode === "detail")
      return goong("place/detail", {
        place_id: z.string().min(1).max(1000).parse(url.searchParams.get("id")),
      });
    const lat = z.coerce
        .number()
        .min(-90)
        .max(90)
        .parse(url.searchParams.get("lat")),
      lng = z.coerce
        .number()
        .min(-180)
        .max(180)
        .parse(url.searchParams.get("lng"));
    return goong("geocode", { latlng: `${lat},${lng}` });
  }
  if (section === "favorites") {
    await ensureProductDeletionSchema();
    const user = (await actor())!;
    if (method === "GET")
      return {
        availableIds:
          url.searchParams.has("lat") && url.searchParams.has("lng")
            ? await availableFavoriteIds(user.id, {
                ...point.parse({
                  lat: Number(url.searchParams.get("lat")),
                  lng: Number(url.searchParams.get("lng")),
                }),
                address: "",
              })
            : undefined,
        favorites: await rows(
          "SELECT p.*,c.name chef_name FROM favorites f JOIN products p ON p.id=f.product_id JOIN chefs c ON c.id=p.chef_id WHERE f.user_id=? AND NOT EXISTS (SELECT 1 FROM product_deletions pd WHERE pd.product_id=p.id) ORDER BY f.created_at DESC",
          [user.id],
        ),
      };
    if (method === "POST") {
      const body = z
        .object({ productId: z.string().max(36), liked: z.boolean() })
        .parse(await req.json());
      if (
        !(await rows("SELECT id FROM products WHERE id=?", [body.productId]))
          .length
      )
        throw new AppError("Món không tồn tại.", 404);
      await transaction(async (db) => {
        if (body.liked) {
          const [p] = await rows<{ chef_id: string }>(
            "SELECT chef_id FROM products WHERE id=?",
            [body.productId],
            db,
          );
          if (!p) throw new AppError("Món không tồn tại.", 404);
          await rows(
            "SELECT id FROM chefs WHERE id=? FOR UPDATE",
            [p.chef_id],
            db,
          );
          await assertProductNotDeleted(body.productId, db);
          await exec(
            "INSERT IGNORE INTO favorites VALUES (?,?,?)",
            [user.id, body.productId, sqlDate()],
            db,
          );
        } else
          await exec(
            "DELETE FROM favorites WHERE user_id=? AND product_id=?",
            [user.id, body.productId],
            db,
          );
      });
      return { ok: true };
    }
  }
  if (section === "notifications") {
    const user = (await actor())!;
    if (action && id === "read" && method === "POST")
      return readNotification(user.id, z.string().min(1).max(36).parse(action));
    if (action === "status" && method === "POST") {
      const scope = z
        .enum(["customer", "chef", "admin"])
        .parse(url.searchParams.get("scope") || "customer");
      await authorizeInbox(user, scope);
      return notificationReadStates(
        user.id,
        z
          .object({ ids: z.array(z.string().min(1).max(36)).max(100) })
          .parse(await req.json()).ids,
      );
    }
    if (action === "counts" && method === "GET")
      return { scopedCounts: await notificationCounts(user.id) };
    if (
      (!action && method === "GET") ||
      (action === "read-all" && method === "POST")
    ) {
      const scope = z
        .enum(["customer", "chef", "admin"])
        .parse(url.searchParams.get("scope") || "customer");
      await authorizeInbox(user, scope);
      const tab = z
        .enum(["order", "news", "promotion", "reconciliation", "system"])
        .optional()
        .parse(url.searchParams.get("tab") || undefined);
      if (method === "POST") return readAllNotifications(user.id, scope, tab);
      return notificationList(
        user.id,
        scope,
        tab,
        url.searchParams.get("cursor") || undefined,
        url.searchParams.get("open") || undefined,
      );
    }
    if (!action && method === "POST") {
      // Old clients can only mark their customer inbox, never chef-only messages.
      return readAllNotifications(user.id, "customer");
    }
  }
  if (section === "addresses") {
    const user = (await actor())!;
    if (method === "GET")
      return {
        addresses: await rows(
          "SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC",
          [user.id],
        ),
      };
    if (method === "POST" || method === "PATCH") {
      const b = addressSchema.parse(await req.json());
      const addressId =
        method === "PATCH" ? z.uuid().parse(action) : randomUUID();
      await transaction(async (db) => {
        // Serialize default changes for this user, including concurrent new addresses.
        await rows("SELECT id FROM users WHERE id=? FOR UPDATE", [user.id], db);
        if (method === "PATCH") {
          const owned = await rows(
            "SELECT id FROM addresses WHERE id=? AND user_id=? FOR UPDATE",
            [addressId, user.id],
            db,
          );
          if (!owned.length) throw new AppError("Không tìm thấy địa chỉ.", 404);
        }
        if (b.isDefault)
          await exec(
            "UPDATE addresses SET is_default=FALSE WHERE user_id=?",
            [user.id],
            db,
          );
        if (method === "PATCH") {
          await exec(
            "UPDATE addresses SET label=?,address=?,lat=?,lng=?,recipient=?,phone=?,is_default=? WHERE id=? AND user_id=?",
            [
              b.label,
              b.address,
              b.lat,
              b.lng,
              b.recipient,
              b.phone,
              b.isDefault,
              addressId,
              user.id,
            ],
            db,
          );
        } else
          await exec(
            "INSERT INTO addresses VALUES (?,?,?,?,?,?,?,?,?)",
            [
              addressId,
              user.id,
              b.label,
              b.address,
              b.lat,
              b.lng,
              b.recipient,
              b.phone,
              b.isDefault,
            ],
            db,
          );
      });
      return { id: addressId };
    }
    if (method === "DELETE") {
      await exec("DELETE FROM addresses WHERE id=? AND user_id=?", [
        action,
        user.id,
      ]);
      return { ok: true };
    }
  }
  if (section === "profile" && method === "PATCH") {
    if (action === "password")
      return changePassword(
        (await actor())!,
        await req.json(),
        digest((await cookies()).get(COOKIE)!.value),
      );
    return updateUserProfile((await actor())!, await req.json());
  }
  if (section === "profile" && method === "DELETE") {
    const result = await softDeleteAccount((await actor())!, await req.json());
    (await cookies()).delete(COOKIE);
    return result;
  }
  if (section === "vouchers" && method === "GET") {
    return {
      vouchers: await rows(
        "SELECT v.id,v.code,v.title,v.chef_id,v.min_subtotal,v.discount_amount,v.expires_at,c.name chef_name FROM vouchers v JOIN chefs c ON c.id=v.chef_id WHERE v.active=TRUE AND v.expires_at>? AND v.used_count<v.max_uses AND NOT EXISTS (SELECT 1 FROM voucher_redemptions vr WHERE vr.voucher_id=v.id AND vr.user_id=?)",
        [sqlDate(), (await actor(false))?.id || ""],
      ),
    };
  }
  if (section === "orders") {
    const user = (await actor())!;
    if (action === "list" && method === "GET")
      return customerOrders(user, url.searchParams);
    if (action === "attempt" && method === "GET") {
      const key = z.string().uuid().parse(url.searchParams.get("key"));
      return {
        id:
          (
            await rows<{ id: string }>(
              "SELECT id FROM orders WHERE user_id=? AND idempotency_key=?",
              [user.id, key],
            )
          )[0]?.id || null,
      };
    }
    if (action === "quote" && method === "POST")
      return quoteOrder(
        user,
        point
          .extend({
            ...deliverySelectionSchema,
            items: checkoutSchema.shape.items,
            voucher: z.string().max(30).optional(),
          })
          .parse(await req.json()),
      );
    if (!action && method === "GET") return { orders: await listOrders(user) };
    if (!action && method === "POST")
      return createOrder(user, checkoutSchema.parse(await req.json()));
    if (action && id === "reorder" && method === "GET") {
      const location = point.parse({
        lat: url.searchParams.has("lat")
          ? Number(url.searchParams.get("lat"))
          : undefined,
        lng: url.searchParams.has("lng")
          ? Number(url.searchParams.get("lng"))
          : undefined,
      });
      return getReorderOptions(user, action, location);
    }
    if (action && id === "qr" && method === "GET") {
      const order = await getOrder(action, user);
      if (
        order.status !== "PLACED" ||
        new Date(order.expires_at.replace(" ", "T") + "Z").getTime() <=
          Date.now()
      )
        throw new AppError("Đơn không còn chờ thanh toán.");
      if (order.payment_status === "PAYMENT_REVIEW")
        throw new AppError(
          "Giao dịch cần đối soát. Không chuyển thêm, hãy liên hệ bếp.",
        );
      return {
        qr: sepayQR({
          bankBin: order.bank_bin,
          accountNo: order.account_no,
          accountName: order.account_name,
          amount: Math.max(0, order.total - Number(order.received_amount)),
          content: order.transfer_content,
          store: order.chef_name,
        }),
      };
    }
    if (action && id === "action" && method === "POST") {
      const b = z
        .object({
          action: z.string().max(30),
          note: z.string().max(500).default(""),
        })
        .parse(await req.json());
      return transition(user, action, b.action, b.note);
    }
    if (action && id === "refund-help" && method === "POST")
      return requestRefundHelp(user, action);
    if (action && id === "exception" && method === "POST") {
      return submitPaymentRequest(user, action, await req.json());
    }
    if (action && id === "exception-resolution" && method === "POST") {
      return submitPaymentResolution(user, action, await req.json());
    }
    if (action && id === "review" && method === "POST") {
      const b = z
        .object({
          rating: z.number().int().min(1).max(5),
          body: z.string().max(1000).default(""),
        })
        .parse(await req.json());
      await transaction(async (db) => {
        const o = await getOrder(action, user, db, true);
        if (o.user_id !== user.id || o.status !== "COMPLETED")
          throw new AppError("Chỉ đánh giá đơn đã hoàn thành của bạn.");
        if (
          (await rows("SELECT id FROM reviews WHERE order_id=?", [o.id], db))
            .length
        )
          throw new AppError("Bạn đã đánh giá đơn này.");
        await exec(
          "INSERT INTO reviews VALUES (?,?,?,?,?,?,?)",
          [randomUUID(), o.id, user.id, o.chef_id, b.rating, b.body, sqlDate()],
          db,
        );
        await exec(
          "UPDATE chefs SET rating=(rating*rating_count+?)/(rating_count+1),rating_count=rating_count+1 WHERE id=?",
          [b.rating, o.chef_id],
          db,
        );
        for (const item of await rows<{ product_id: string }>(
          "SELECT DISTINCT product_id FROM order_items WHERE order_id=?",
          [o.id],
          db,
        ))
          await exec(
            "UPDATE products SET rating=(rating*rating_count+?)/(rating_count+1),rating_count=rating_count+1 WHERE id=?",
            [b.rating, item.product_id],
            db,
          );
      });
      return { ok: true };
    }
    if (action && method === "GET") {
      await expireOrders();
      const order = await getOrder(action, user);
      if (kitchenResponse(order, Date.now())?.alert) {
        // An open order can catch up even while the background service is idle.
        const alert = await checkKitchenResponse(order.id).catch(() =>
          console.error("Kitchen reminder failed"),
        );
        if (alert) order.kitchen_alert = alert;
      }
      let paymentRequests = await listPaymentRequests(action);
      if (
        paymentRequests.some(
          (r) =>
            !r.escalated_at &&
            (r.overdue || (r.remind_at && r.remind_at <= sqlDate())),
        )
      ) {
        const sent = await processRefundReminders(new Date(), action).catch(
          () => console.error("Refund reminder failed"),
        );
        if (sent) paymentRequests = await listPaymentRequests(action);
      }
      return {
        order,
        deliveryPricing: await savedDeliveryPricing(action),
        paymentRequests,
        items: await withToppings(
          await rows<any>("SELECT * FROM order_items WHERE order_id=?", [
            action,
          ]),
        ),
        events: await rows(
          "SELECT status,note,created_at FROM order_events WHERE order_id=? ORDER BY created_at, CASE status WHEN 'PLACED' THEN 0 WHEN 'PAID' THEN 1 WHEN 'ACCEPTED' THEN 2 ELSE 3 END",
          [action],
        ),
        review:
          (
            await rows("SELECT rating,body FROM reviews WHERE order_id=?", [
              action,
            ])
          )[0] || null,
      };
    }
  }
  if (section === "chef") {
    const user = (await actor())!;
    if (action === "application" && method === "POST") {
      const result = await applyChef(user, await req.json());
      clearChefReports();
      return result;
    }
    if (action === "application" && method === "GET")
      return {
        chef:
          (await rows("SELECT * FROM chefs WHERE user_id=?", [user.id]))[0] ||
          null,
      };
    await requireRole("chef");
    if (action === "workspace" && method === "GET")
      return chefWorkOrders(user, url.searchParams);
    if (action === "stock" && method === "POST")
      return updateChefStock(user, await req.json());
    if (!action && method === "GET")
      return chefOverview(user, url.searchParams.get("date") || undefined);
    if (action === "schedules" && method === "GET")
      return chefSchedules(user, url.searchParams.get("date") || serviceDate());
    if (action === "schedules" && method === "POST")
      return saveChefSchedule(user, await req.json());
    if (action === "orders" && method === "GET")
      return {
        orders: await listOrders(
          user,
          true,
          url.searchParams.get("filter") === "active",
          url.searchParams.get("filter") || "",
        ),
      };
    if (action === "sepay") {
      const c = await ownedChef(user);
      if (!id && method === "GET")
        return sepayConfig(
          String(c.id),
          new URL(process.env.SITE_URL || req.url).origin,
        );
      if (id === "key" && method === "POST")
        return { apiKey: generateWebhookKey() };
      if (!id && method === "POST")
        return saveSePayConfig(String(c.id), user.id, await req.json());
      if (id === "qr" && method === "POST") {
        if (!c.bank_bin || !c.account_no || !c.account_name)
          throw new AppError("Lưu thông tin ngân hàng trước khi tạo QR mẫu.");
        return {
          qr: sepayQR({
            bankBin: String(c.bank_bin),
            accountNo: String(c.account_no),
            accountName: String(c.account_name),
            amount: 1000,
            content: "TGBDTEST",
            store: String(c.name),
          }),
        };
      }
    }
    if (action === "bank" && method === "POST")
      return saveBank(user, await req.json());
    if (action === "settings" && method === "POST") {
      return saveKitchenSettings(user, await req.json());
    }
    if (action === "products" && id && method === "DELETE") {
      if (!z.uuid().safeParse(id).success)
        throw new AppError("Mã món không hợp lệ.", 400);
      const result = await deleteChefProduct(user, id);
      clearProductReports();
      clearChefReports();
      return result;
    }
    if (action === "products" && (method === "POST" || method === "PATCH"))
      return saveProduct(user, await req.json(), id);
    if (action === "kitchen" && method === "POST")
      return setKitchen(
        user,
        z.object({ isOpen: z.boolean() }).parse(await req.json()).isOpen,
      );
    if (action === "menu-copy" && method === "POST")
      return copyTomorrowMenu(user);
    if (
      action === "menu" &&
      id &&
      path[3] === "toppings" &&
      path.length === 4 &&
      method === "PATCH"
    )
      return setMenuTopping(user, id, await req.json());
    if (action === "menu" && method === "POST")
      return saveMenus(user, menuSaveSchema.parse(await req.json()));
  }
  if (section === "admin") {
    const user = await requireRole("admin");
    if (action === "preorders") {
      if (id === "overview" && method === "GET") return adminPreorderOverview();
      if (method === "GET") return preorderSettings();
      if (method === "POST")
        return savePreorderSettings(user, await req.json());
    }
    if (action === "home-popups") {
      if (method === "GET") return { settings: await getHomePopupSettings() };
      if (method === "POST") {
        const input = await req.json();
        return transaction(async (db) => {
          const settings = await saveHomePopupSettings(input, db);
          await audit(db, user, "home-popups.update", "home-popups", settings);
          return { settings };
        });
      }
    }
    if (action === "chefs" && id === "applications") {
      if (method === "GET") return chefApplicationAlerts(user.id);
      if (method === "POST")
        return seeChefApplications(user.id, await req.json());
    }
    if (action === "users" && id === "registrations") {
      if (method === "GET") return registrationAlerts(user.id);
      if (method === "POST") return seeRegistrations(user.id, await req.json());
    }
    if (action === "order-analytics" && method === "GET") {
      if (id === "detail")
        return adminOrderDetail(path[3] || "", url.searchParams);
      return adminOrderAnalytics(id || "summary", url.searchParams);
    }
    if (action === "order-analytics" && id === "settings" && method === "POST")
      return saveOrderThresholds(user, await req.json());
    if (
      action === "order-analytics" &&
      id === "transition" &&
      method === "POST"
    ) {
      const b = z
        .object({
          action: z.enum([
            "ACCEPTED",
            "PREPARING",
            "DELIVERING",
            "DELIVERED",
            "COMPLETED",
            "CANCELLED",
          ]),
          reason: z.string().trim().min(5).max(500),
        })
        .parse(await req.json());
      const result = await transition(user, path[3] || "", b.action, b.reason);
      clearOrderReports();
      return result;
    }
    if (action === "product-analytics" && method === "GET") {
      if (id === "detail")
        return adminProductDetail(path[3] || "", url.searchParams);
      return adminProductAnalytics(id || "summary", url.searchParams);
    }
    if (
      action === "product-analytics" &&
      id === "settings" &&
      method === "POST"
    )
      return saveProductThresholds(user, await req.json());
    if (action === "chef-analytics" && method === "GET") {
      if (id === "detail")
        return adminChefDetailReport(path[3] || "", url.searchParams);
      return adminChefAnalytics(id || "summary", url.searchParams);
    }
    if (action === "chef-analytics" && id === "settings" && method === "POST")
      return saveChefThresholds(user, await req.json());
    if (action === "users" && method === "GET") {
      if (id === "report") return adminUsersReport(url.searchParams);
      if (id) return adminUserDetail(id, url.searchParams);
      return adminUsersList(url.searchParams);
    }
    if (action === "analytics" && method === "GET")
      return adminAnalytics(id || "summary", url.searchParams);
    if (action === "analytics" && method === "POST")
      return mutateAnalytics(user, id || "", await req.json());
    if (action === "analytics" && method === "DELETE")
      return mutateAnalytics(
        user,
        id === "goals" ? "delete-goal" : id === "costs" ? "delete-cost" : "",
        {},
        path[3],
      );
    if (!action && method === "GET") return adminOverview();
    if (action === "orders" && method === "GET")
      return {
        orders: await listOrders(
          user,
          true,
          url.searchParams.get("filter") === "active",
        ),
      };
    if (action === "chefs" && id && method === "GET")
      return adminChefDetail(id);
    if (action === "chefs" && method === "POST") {
      const b = z
        .object({
          status: z.enum([
            "approved",
            "rejected",
            "needs_changes",
            "suspended",
          ]),
          reason: z.string().trim().max(1000).default(""),
        })
        .parse(await req.json());
      if (b.status !== "approved" && b.reason.length < 3)
        throw new AppError("Nhập lý do ít nhất 3 ký tự.");
      await ensureUserAccountSchema();
      if (b.status === "approved") await ensureChefApplicationAlertSchema();
      await transaction(async (db) => {
        // Serialize with account locking, role changes and soft deletion.
        await exec(
          "INSERT IGNORE INTO platform_settings (id,value) VALUES ('account-access-lock',JSON_OBJECT())",
          [],
          db,
        );
        await rows(
          "SELECT id FROM platform_settings WHERE id='account-access-lock' FOR UPDATE",
          [],
          db,
        );
        const [admin] = await rows<{ role: string; active: number }>(
          "SELECT role,active FROM users WHERE id=? FOR UPDATE",
          [user.id],
          db,
        );
        if (!admin || admin.role !== "admin" || !admin.active)
          throw new AppError(
            "Quyền quản trị của bạn đã thay đổi. Hãy đăng nhập lại.",
            403,
          );
        const c = (
          await rows<{ id: string; user_id: string; name: string }>(
            "SELECT id,user_id,name FROM chefs WHERE id=? FOR UPDATE",
            [id],
            db,
          )
        )[0];
        if (!c) throw new AppError("Không tìm thấy bếp.", 404);
        if (b.status === "approved") {
          const [owner] = await rows<{ active: number }>(
            "SELECT active FROM users WHERE id=? FOR UPDATE",
            [c.user_id],
            db,
          );
          const [deleted] = await rows(
            "SELECT user_id FROM user_account_details WHERE user_id=? AND deleted_at IS NOT NULL",
            [c.user_id],
            db,
          );
          if (deleted)
            throw new AppError(
              "Tài khoản chủ bếp đã bị xóa; không thể duyệt hoặc mở lại bếp.",
              409,
            );
          if (!owner || !owner.active)
            throw new AppError(
              "Tài khoản chủ bếp đang bị khóa. Hãy mở khóa tài khoản trong mục Users trước khi duyệt hoặc mở lại bếp.",
              409,
            );
        }
        await exec(
          "UPDATE chefs SET status=?,rejection_reason=? WHERE id=?",
          [b.status, b.reason, id],
          db,
        );
        if (b.status === "approved") {
          await exec(
            'UPDATE users SET role="chef" WHERE id=? AND role<>"admin"',
            [c.user_id],
            db,
          );
          await seeApprovedChefApplications(db, c.id);
        }
        if (b.status === "suspended")
          await exec(
            "UPDATE kitchen_sessions SET is_open=FALSE WHERE chef_id=?",
            [id],
            db,
          );
        await notify(
          db,
          c.user_id,
          "system",
          "Hồ sơ bếp cập nhật",
          `${c.name}: ${b.status === "approved" ? "Đã được duyệt" : b.reason || "Vui lòng kiểm tra hồ sơ."}`,
          "/chef",
          { scope: "customer", eventType: "CHEF_APPLICATION" },
        );
        await audit(db, user, "chef.status", id!, b);
        await analyticsLive(db, id!);
      });
      clearChefReports();
      return { ok: true };
    }
    if (action === "users" && method === "DELETE")
      return adminSoftDeleteAccount(user, id || "", await req.json());
    if (action === "users" && path[3] === "restore" && method === "POST") {
      const result = await adminRestoreAccount(
        user,
        id || "",
        await req.json(),
      );
      if (result.changed) {
        clearChefReports();
        clearProductReports();
      }
      return result;
    }
    if (action === "users" && method === "POST") {
      const result = await updateAccountAccess(
        user,
        id || "",
        await req.json(),
      );
      if (result.changed) {
        clearChefReports();
        clearProductReports();
      }
      return result;
    }
    if (action === "products" && method === "POST") {
      await ensureProductDeletionSchema();
      const b = z
        .object({
          active: z.boolean(),
          reason: z.string().trim().min(3).max(500),
        })
        .parse(await req.json());
      await transaction(async (db) => {
        const p = (
          await rows<{ user_id: string; name: string }>(
            "SELECT c.user_id,p.name FROM products p JOIN chefs c ON c.id=p.chef_id WHERE p.id=?",
            [id],
            db,
          )
        )[0];
        if (!p) throw new AppError("Món không tồn tại.", 404);
        await rows(
          "SELECT id FROM chefs WHERE user_id=? FOR UPDATE",
          [p.user_id],
          db,
        );
        await rows("SELECT id FROM products WHERE id=? FOR UPDATE", [id], db);
        await assertProductNotDeleted(id!, db);
        await exec(
          "UPDATE products SET active=? WHERE id=?",
          [b.active, id],
          db,
        );
        await notify(
          db,
          p.user_id,
          "system",
          "Món cập nhật",
          `${p.name}: ${b.reason}`,
          "/chef?tab=products",
        );
        await audit(db, user, "product.active", id!, b);
        await analyticsLive(db, id!);
      });
      clearProductReports();
      clearChefReports();
      return { ok: true };
    }
    if (action === "meals" && method === "POST") {
      await preorderSettings();
      const mealSchema = z.object({
        cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        dayOffset: z.number().int().min(0).max(1),
      });
      const input = await req.json();
      const updates = id
        ? [{ id, ...mealSchema.parse(input) }]
        : z
            .object({
              meals: z
                .array(mealSchema.extend({ id: z.string().min(1).max(20) }))
                .min(1)
                .max(20)
                .refine(
                  (v) => new Set(v.map((m) => m.id)).size === v.length,
                  "Bữa bị lặp trong danh sách.",
                ),
            })
            .parse(input).meals;
      updates.sort((a, b) => a.id.localeCompare(b.id));
      await transaction(async (db) => {
        const exists = await rows<{ id: string }>(
          "SELECT id FROM meal_settings WHERE id IN (?) ORDER BY id FOR UPDATE",
          [updates.map((m) => m.id)],
          db,
        );
        if (exists.length !== updates.length)
          throw new AppError("Có bữa không tồn tại. Hãy tải lại cài đặt.");
        for (const b of updates) {
          await exec(
            "UPDATE meal_settings SET cutoff_time=?,day_offset=? WHERE id=?",
            [b.cutoff, b.dayOffset, b.id],
            db,
          );
          for (const m of await rows<{ id: string; service_date: string }>(
            "SELECT m.id,k.service_date FROM daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id WHERE m.meal_id=? AND m.cutoff_at>? AND NOT EXISTS (SELECT 1 FROM preorder_meals sm WHERE sm.session_id=m.session_id AND sm.meal_id=m.meal_id)",
            [b.id, sqlDate()],
            db,
          ))
            await exec(
              "UPDATE daily_menu SET cutoff_at=? WHERE id=?",
              [sqlDate(cutoffAt(m.service_date, b.cutoff, b.dayOffset)), m.id],
              db,
            );
          await audit(db, user, "meal.cutoff", b.id, b);
        }
      });
      return { ok: true };
    }
    if (action === "campaigns" && method === "POST") {
      const b = z
        .object({
          name: z.string().min(3).max(150),
          active: z.boolean(),
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
        })
        .refine(
          (x) => new Date(x.endsAt) > new Date(x.startsAt),
          "Ngày kết thúc phải sau ngày bắt đầu.",
        )
        .parse(await req.json());
      await transaction(async (db) => {
        if (b.active) await exec("UPDATE campaigns SET active=FALSE", [], db);
        const campaignId = id || randomUUID();
        await exec(
          "INSERT INTO campaigns VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),active=VALUES(active),starts_at=VALUES(starts_at),ends_at=VALUES(ends_at)",
          [
            campaignId,
            b.name,
            b.active,
            sqlDate(new Date(b.startsAt)),
            sqlDate(new Date(b.endsAt)),
            sqlDate(),
          ],
          db,
        );
        await queueBroadcast(
          db,
          "chef",
          "promotion",
          b.active ? "Sự kiện sale đang mở" : "Sự kiện sale đã tắt",
          b.active
            ? `${b.name}: hãy cập nhật giá sale trong thực đơn.`
            : b.name,
          "/chef?tab=menu",
        );
        await audit(db, user, "campaign.saved", campaignId, b);
      });
      return { ok: true };
    }
    if (action === "news" && method === "POST") {
      const b = z
        .object({
          title: z.string().min(3).max(150),
          body: z.string().min(5).max(2000),
          audience: z.enum(["user", "chef", "all"]),
        })
        .parse(await req.json());
      await transaction(async (db) => {
        await queueBroadcast(
          db,
          b.audience,
          "news",
          b.title,
          b.body,
          "/notifications",
        );
        await audit(db, user, "news.queued", null, {
          title: b.title,
          audience: b.audience,
        });
      });
      return { ok: true };
    }
    if (action === "banners" && method === "POST") {
      const b = z
        .object({
          title: z.string().min(3).max(150),
          body: z.string().max(500),
          imageUrl: z.url().nullable(),
          href: z
            .string()
            .max(255)
            .refine((x) => x.startsWith("/") && !x.startsWith("//")),
          active: z.boolean(),
        })
        .parse(await req.json());
      const bannerId = id || randomUUID();
      await exec(
        "INSERT INTO banners VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),body=VALUES(body),image_url=VALUES(image_url),href=VALUES(href),active=VALUES(active)",
        [bannerId, b.title, b.body, b.imageUrl, b.href, b.active, 0],
      );
      return { ok: true };
    }
    if (action === "vouchers" && method === "POST") {
      const b = z
        .object({
          code: z.string().regex(/^[A-Z0-9]{3,30}$/),
          title: z.string().min(3).max(150),
          chefId: z.string().max(36),
          discountAmount: z.number().int().min(1000).max(1000000),
          minSubtotal: z.number().int().min(0),
          maxUses: z.number().int().min(1).max(100000),
          expiresAt: z.iso.datetime(),
          active: z.boolean(),
        })
        .parse(await req.json());
      await exec("INSERT INTO vouchers VALUES (?,?,?,?,?,?,?,?,?,?)", [
        randomUUID(),
        b.code,
        b.title,
        b.chefId,
        b.discountAmount,
        b.minSubtotal,
        b.maxUses,
        0,
        sqlDate(new Date(b.expiresAt)),
        b.active,
      ]);
      return { ok: true };
    }
    if (action === "delivery" && method === "POST") {
      const b = z
        .object({
          baseFee: z.number().int().min(0).max(100000),
          perKm: z.number().int().min(0).max(20000),
        })
        .parse(await req.json());
      await exec(
        'INSERT INTO platform_settings VALUES ("delivery",?) ON DUPLICATE KEY UPDATE value=VALUES(value)',
        [JSON.stringify(b)],
      );
      return { ok: true };
    }
    if (action === "exceptions" && method === "POST") {
      if (!id) throw new AppError("Thiếu mã yêu cầu.");
      return reviewPaymentException(user, id, await req.json());
    }
  }
  if (section === "upload" && method === "POST") {
    const user = (await actor())!;
    if (
      Number(req.headers.get("content-length") || 0) >
      3 * 1024 * 1024 + 128 * 1024
    )
      throw new AppError("Tệp tải lên quá lớn. Chọn tệp tối đa 3 MB.", 413);
    const form = await req.formData(),
      file = form.get("file"),
      kind = form.get("kind") === "document" ? "document" : "image";
    if (!(file instanceof File) || file.size === 0)
      throw new AppError("Chọn tệp tối đa 3 MB.");
    if (file.size > 3 * 1024 * 1024)
      throw new AppError("Tệp tải lên quá lớn. Chọn tệp tối đa 3 MB.", 413);
    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
        ...(kind === "document" ? ["application/pdf"] : []),
      ].includes(file.type)
    )
      throw new AppError("Định dạng tệp chưa hỗ trợ.");
    const bytes = new Uint8Array(await file.arrayBuffer()),
      magic = Array.from(bytes.slice(0, 4))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
    if (!(
      magic === "89504e47" ||
      magic.startsWith("ffd8ff") ||
      (magic === "52494646" &&
        new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP") ||
      (kind === "document" && magic === "25504446")
    ))
      throw new AppError("Nội dung tệp không đúng định dạng.");
    const token =
      kind === "document"
        ? process.env.BLOB_PRIVATE_READ_WRITE_TOKEN
        : process.env.BLOB_PUBLIC_READ_WRITE_TOKEN;
    if (!token) throw new AppError("Vercel Blob chưa được cấu hình.", 503);
    const isImage = file.type.startsWith("image/");
    let storedBytes = Buffer.from(bytes),
      storedContentType = file.type,
      storedName = file.name,
      extension =
        file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
    if (isImage) {
      try {
        const image = sharp(bytes).rotate();
        if (kind === "image" && form.get("purpose") === "avatar")
          image.resize(512, 512, { fit: "cover", withoutEnlargement: true });
        storedBytes = await image.webp({ quality: 82, effort: 4 }).toBuffer();
      } catch {
        throw new AppError("Không thể chuyển đổi ảnh đã tải lên.");
      }
      storedContentType = "image/webp";
      storedName = file.name.replace(/\.[^.]+$/, "") + ".webp";
      extension = "webp";
    }
    const assetId = randomUUID(),
      pathname = `${kind}/${user.id}/${assetId}.${extension}`;
    const blob = await put(pathname, storedBytes, {
      access: kind === "document" ? "private" : "public",
      token,
      contentType: storedContentType,
    });
    await exec("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)", [
      assetId,
      user.id,
      kind,
      blob.url,
      blob.pathname,
      storedContentType,
      storedName,
      sqlDate(),
    ]);
    return {
      id: assetId,
      url: kind === "document" ? `/api/files/${assetId}` : blob.url,
    };
  }
  if (section === "files" && method === "GET") {
    const user = (await actor())!,
      asset = (
        await rows<{ user_id: string; url: string; content_type: string }>(
          "SELECT * FROM assets WHERE id=?",
          [action],
        )
      )[0];
    if (
      !asset ||
      (asset.user_id !== user.id &&
        user.role !== "admin" &&
        !(await canReadPaymentEvidence(user.id, action)))
    )
      throw new AppError("Không có quyền xem tệp.", 403);
    const r = await get(asset.url, {
      access: "private",
      token: process.env.BLOB_PRIVATE_READ_WRITE_TOKEN,
    });
    if (!r || r.statusCode !== 200)
      throw new AppError("Không đọc được tệp.", 404);
    return new Response(r.stream, {
      headers: {
        "content-type": asset.content_type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (section === "realtime" && action === "ticket" && method === "GET") {
    const user = (await actor())!,
      token = (await cookies()).get(COOKIE)!.value,
      secret = process.env.AUTH_SECRET;
    if (!secret || secret.length < 32)
      throw new AppError("Cấu hình realtime chưa hợp lệ.", 503);
    return {
      ticket: await new SignJWT({ sid: digest(token) })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(user.id)
        .setIssuedAt()
        .setExpirationTime("60s")
        .sign(new TextEncoder().encode(secret)),
    };
  }
  if (section === "cron" && method === "GET") {
    if (
      !process.env.CRON_SECRET ||
      req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
    )
      throw new AppError("Không có quyền.", 401);
    await expireOrders();
    await processPreorderReminders();
    const deliveryReminders = await processDeliveryReminders();
    const kitchenReminders = await processKitchenReminders();
    const refundReminders = await processRefundReminders();
    await processBroadcasts();
    await processPushQueue();
    await exec("DELETE FROM sessions WHERE expires_at<?", [sqlDate()]);
    await ensureSessionRevocationSchema();
    await exec("DELETE FROM revoked_sessions WHERE expires_at<?", [sqlDate()]);
    await ensurePasswordResetSchema();
    await exec("DELETE FROM password_reset_tokens WHERE expires_at<?", [
      sqlDate(),
    ]);
    await exec(
      "DELETE FROM outbox_receipts WHERE created_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY)",
    );
    return { ok: true, deliveryReminders, kitchenReminders, refundReminders };
  }
  throw new AppError("Không tìm thấy chức năng.", 404);
}
const handle = api(async (req) => {
  // Initialize before business transactions acquire pool connections.
  if (pushConfig().configured) await ensurePushSchema();
  const result = await dispatch(req);
  const path = new URL(req.url).pathname;
  if (
    (["POST", "PATCH", "DELETE"].includes(req.method) &&
      !path.startsWith("/api/analytics/") &&
      path !== "/api/cart/availability" &&
      path !== "/api/push/status") ||
    (req.method === "GET" && path.startsWith("/api/orders"))
  )
    dispatchPushAfterResponse(path.startsWith("/api/admin/"));
  return result;
});
export const GET = handle,
  POST = handle,
  PATCH = handle,
  DELETE = handle;
