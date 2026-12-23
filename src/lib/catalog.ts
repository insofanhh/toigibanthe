import { ensureRefundSchema } from "./refund-store";
import { availableToppingMenus } from "./topping-store";
import { ensureProductDeletionSchema } from "./product-deletion-schema";
import { ensureAutomaticDeliverySlots } from "./automatic-delivery";
import {
  AVAILABLE_MENU_SQL,
  catalogScope,
  type CatalogDay,
} from "./menu-availability";
import { ensurePreorderSchema } from "./preorder-schema";
import { preorderSettings, deliverySlots } from "./preorders";
import {
  scheduleMode,
  nextServiceDate,
  type MenuOption,
} from "./preorder-domain";
import { rows, sqlDate } from "./db";
import {
  cutoffAt,
  parseUTC,
  serviceDate,
  type Dish,
  type Feed,
  type Location,
  type MealId,
  type ChefMapFeed,
} from "./domain";

export async function nearbyMapChefs(location: Location): Promise<ChefMapFeed> {
  await ensureRefundSchema();
  await ensureProductDeletionSchema();
  await ensurePreorderSchema();
  await ensureAutomaticDeliverySlots();
  const now = new Date();
  const settings = await preorderSettings();
  const scope = catalogScope("all", now, settings.enabled);
  const chefs = await rows<{
    id: string;
    name: string;
    bio: string;
    area: string;
    avatar: string;
    rating: number;
    ratingCount: number;
    completedOrders: number;
    lat: number;
    lng: number;
    radiusKm: number;
    distance: number;
  }>(
    `WITH clock AS (SELECT CAST(? AS DATETIME(3)) now_at) SELECT c.id,c.name,c.bio,c.area,c.avatar_url avatar,c.rating,c.rating_count ratingCount,
      c.completed_orders completedOrders,c.lat,c.lng,c.radius_km radiusKm,
      6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat))))) distance
      FROM clock CROSS JOIN chefs c JOIN users u ON u.id=c.user_id
      WHERE c.status='approved' AND u.active=TRUE
      AND EXISTS (
        SELECT 1 FROM kitchen_sessions k JOIN daily_menu m ON m.session_id=k.id
        JOIN products p ON p.id=m.product_id JOIN meal_settings ms ON ms.id=m.meal_id
        LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
        WHERE k.chef_id=c.id AND p.chef_id=c.id AND p.active=TRUE
        AND ${AVAILABLE_MENU_SQL} AND ${scope.sql}
      )
      HAVING distance<=radiusKm ORDER BY distance,c.id`,
    [sqlDate(now), location.lat, location.lng, location.lat, ...scope.values],
  );
  return {
    chefs: chefs.map((c) => ({
      ...c,
      lat: Number(c.lat),
      lng: Number(c.lng),
      radiusKm: Number(c.radiusKm),
      distance: Number(c.distance),
    })),
    serverNow: new Date().toISOString(),
  };
}
export async function feed(
  location: Location,
  options: {
    userId?: string;
    meal?: string;
    search?: string;
    offset?: number;
    limit?: number;
    sale?: boolean;
    favorite?: boolean;
    productId?: string;
    chefId?: string;
    day?: CatalogDay;
    sort?: "near" | "rating" | "price";
    maxPrice?: number;
    receiving?: "all" | "regular" | "preorder";
  } = {},
  at = new Date(),
): Promise<Feed> {
  await ensureRefundSchema();
  await ensureProductDeletionSchema();
  await ensurePreorderSchema();
  await ensureAutomaticDeliverySlots();
  const now = sqlDate(at),
    today = serviceDate(at);
  const day = options.day || "all";
  const settings = await preorderSettings();
  const scope = catalogScope(day, at, settings.enabled);
  const conditions = [
    "c.status='approved'",
    "u.active=TRUE",
    "p.active=TRUE",
    AVAILABLE_MENU_SQL,
    scope.sql,
  ];
  const values: unknown[] = [
    now,
    location.lat,
    location.lng,
    location.lat,
    options.userId || "",
    ...scope.values,
  ];
  for (const [key, value] of [
    ["m.meal_id", options.meal],
    ["p.id", options.productId],
    ["c.id", options.chefId],
  ] as const)
    if (value) {
      conditions.push(`${key}=?`);
      values.push(value);
    }
  if (options.search) {
    conditions.push("(p.name LIKE ? OR c.name LIKE ?)");
    values.push(`%${options.search}%`, `%${options.search}%`);
  }
  if (options.receiving === "regular")
    conditions.push("(sm.id IS NULL OR sm.opens_at<=clock.now_at)");
  if (options.receiving === "preorder")
    conditions.push("sm.opens_at>clock.now_at");
  if (options.favorite) conditions.push("f.user_id IS NOT NULL");
  if (options.sale)
    conditions.push(
      "ca.active=TRUE AND ca.starts_at<=clock.now_at AND ca.ends_at>clock.now_at AND m.sale_price>0 AND m.sale_price<p.price",
    );
  const priceSQL =
    "CASE WHEN ca.active=TRUE AND ca.starts_at<=clock.now_at AND ca.ends_at>clock.now_at AND m.sale_price>0 AND m.sale_price<p.price THEN m.sale_price ELSE p.price END";
  const orderBy =
    options.sort === "rating"
      ? "(rating*rating_count)/(rating_count+10) DESC,distance,id"
      : options.sort === "price"
        ? "display_price,distance,id"
        : "distance,id";
  const offset = options.offset || 0,
    limit = Math.min(options.limit || 60, 100);
  // Paginate distinct products first, then return every meal of those products.
  const data = await rows<any>(
    `WITH clock AS (SELECT CAST(? AS DATETIME(3)) now_at), candidates AS (
    SELECT p.*,m.id menu_id,m.meal_id,m.stock,m.cutoff_at,m.sale_price,k.service_date,
    sm.id schedule_id,sm.opens_at,sm.cancel_before,sm.preorder_enabled,
    c.name chef_name,c.avatar_url chef_avatar,c.bio,c.area,c.radius_km,
    c.rating chef_rating,c.rating_count chef_rating_count,c.completed_orders,
    6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat))))) distance,
    (ca.active=TRUE AND ca.starts_at<=clock.now_at AND ca.ends_at>clock.now_at) campaign_active,
    ${priceSQL} display_price,
    CASE WHEN sm.id IS NULL OR sm.opens_at<=clock.now_at THEN 0 ELSE 1 END mode_rank,
    (f.user_id IS NOT NULL) liked
    FROM clock CROSS JOIN daily_menu m JOIN products p ON p.id=m.product_id JOIN kitchen_sessions k ON k.id=m.session_id
    JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id JOIN meal_settings ms ON ms.id=m.meal_id
    LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
    LEFT JOIN campaigns ca ON ca.id=m.campaign_id LEFT JOIN favorites f ON f.product_id=p.id AND f.user_id=?
    WHERE ${conditions.join(" AND ")}
  ), nearby AS (SELECT * FROM candidates WHERE distance<=radius_km),
  ranked AS (SELECT n.*,ROW_NUMBER() OVER (PARTITION BY id ORDER BY mode_rank,CASE WHEN mode_rank=0 THEN cutoff_at END,display_price,menu_id) preference FROM nearby n),
  products_page AS (SELECT id,distance,ROW_NUMBER() OVER (ORDER BY ${orderBy}) page_rank FROM ranked WHERE preference=1 ${options.maxPrice ? "AND display_price<=?" : ""} ORDER BY ${orderBy} LIMIT ? OFFSET ?)
  SELECT n.* FROM nearby n JOIN products_page page ON page.id=n.id ORDER BY page.page_rank,n.cutoff_at,n.menu_id`,
    [
      ...values,
      ...(options.maxPrice ? [options.maxPrice] : []),
      limit + 1,
      offset,
    ],
  );
  const slots = await deliverySlots(
    [...new Set(data.map((r) => r.schedule_id).filter(Boolean))] as string[],
    undefined,
    at,
  );
  const groups = new Map<string, any[]>();
  for (const r of data) {
    if (!groups.has(r.id)) groups.set(r.id, []);
    groups.get(r.id)!.push(r);
  }
  const hasMore = groups.size > limit;
  const selected = [...groups.values()].slice(0, limit);
  const toppingMenus = await availableToppingMenus(
    selected.flatMap((group) => group.map((m) => m.menu_id)),
  );
  const dishes: Dish[] = selected.map((group) => {
    const r = group[0];
    const choices: MenuOption[] = group.map((m) => ({
      menuId: m.menu_id,
      hasToppings: toppingMenus.has(m.menu_id),
      meal: m.meal_id,
      stock: Number(m.stock),
      price:
        m.campaign_active && m.sale_price && m.sale_price < m.price
          ? m.sale_price
          : m.price,
      originalPrice: m.price,
      cutoffAt: m.cutoff_at.replace(" ", "T") + "Z",
      serviceDate: m.service_date,
      scheduleId: m.schedule_id || undefined,
      opensAt: m.opens_at ? m.opens_at.replace(" ", "T") + "Z" : undefined,
      cancelBefore: m.cancel_before
        ? m.cancel_before.replace(" ", "T") + "Z"
        : undefined,
      mode: m.schedule_id
        ? scheduleMode(
            m.service_date,
            m.opens_at,
            m.cutoff_at,
            Boolean(m.preorder_enabled) && settings.enabled,
            at,
          ) || "WAITING"
        : "REGULAR",
      slots: slots[m.schedule_id] || [],
    }));
    const choice = [...choices].sort(
      (a, b) =>
        ({ REGULAR: 0, PREORDER: 1, WAITING: 2 })[a.mode] -
          { REGULAR: 0, PREORDER: 1, WAITING: 2 }[b.mode] ||
        (a.mode === "REGULAR"
          ? Date.parse(a.cutoffAt) - Date.parse(b.cutoffAt)
          : 0) ||
        a.price - b.price,
    )[0];
    return {
      id: r.id,
      chefId: r.chef_id,
      chefName: r.chef_name,
      chefAvatar: r.chef_avatar,
      name: r.name,
      description: r.description,
      ingredients: r.ingredients || "",
      image: r.image_url,
      rating: Number(r.rating),
      ratingCount: r.rating_count,
      distance: Number(r.distance),
      prepMinutes: r.prep_minutes,
      liked: Boolean(r.liked),
      ...choice,
      price: choice.price,
      options: choices,
    };
  });
  const chefs = [
    ...new Map(
      selected.map((group) => {
        const r = group[0];
        return [
          r.chef_id,
          {
            id: r.chef_id,
            name: r.chef_name,
            bio: r.bio,
            area: r.area,
            avatar: r.chef_avatar,
            rating: r.chef_rating,
            ratingCount: r.chef_rating_count,
            completedOrders: r.completed_orders,
            distance: r.distance,
          },
        ];
      }),
    ).values(),
  ] as Feed["chefs"];
  const meals = await rows<{
    id: MealId;
    name: string;
    cutoff_time: string;
    day_offset: number;
  }>("SELECT * FROM meal_settings ORDER BY sort_order");
  const publishedCutoffs = await rows<{ meal_id: string; cutoff_at: string }>(
    "SELECT s.meal_id,MAX(s.cutoff_at) cutoff_at FROM preorder_meals s JOIN kitchen_sessions k ON k.id=s.session_id WHERE k.service_date=? AND s.state='published' GROUP BY s.meal_id",
    [day === "tomorrow" ? nextServiceDate(at) : today],
  );
  const categoryScope = catalogScope(day, at, settings.enabled);
  const mealAvailability = await rows<{
    meal_id: MealId;
    is_preorder: number;
  }>(
    `WITH clock AS (SELECT CAST(? AS DATETIME(3)) now_at)
    SELECT DISTINCT m.meal_id,(sm.opens_at>clock.now_at) is_preorder FROM clock CROSS JOIN daily_menu m JOIN kitchen_sessions k ON k.id=m.session_id
    JOIN products p ON p.id=m.product_id JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id
    JOIN meal_settings ms ON ms.id=m.meal_id LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
    WHERE c.status='approved' AND u.active=TRUE AND p.active=TRUE AND ${AVAILABLE_MENU_SQL} AND ${categoryScope.sql}
    AND 6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat)))))<=c.radius_km`,
    [now, ...categoryScope.values, location.lat, location.lng, location.lat],
  );
  const campaign =
    (
      await rows<{ id: string; name: string }>(
        "SELECT id,name FROM campaigns WHERE active=TRUE AND starts_at<=? AND ends_at>? LIMIT 1",
        [now, now],
      )
    )[0] || null;
  return {
    dishes,
    chefs,
    serviceDate: today,
    meals: meals.map((m) => {
      const currentEnd = cutoffAt(today, m.cutoff_time, m.day_offset);
      const published = publishedCutoffs.find((s) => s.meal_id === m.id);
      const cutoff = new Date(
        Math.max(
          currentEnd.getTime(),
          published ? parseUTC(published.cutoff_at).getTime() : 0,
        ),
      );
      return {
        id: m.id,
        name: m.name,
        cutoff: m.cutoff_time,
        cutoffAt: cutoff.toISOString(),
        disabled: !mealAvailability.some((row) => row.meal_id === m.id),
        preorder: mealAvailability.some(
          (row) => row.meal_id === m.id && Boolean(row.is_preorder),
        ),
      };
    }),
    campaign,
    banners: await rows(
      "SELECT id,title,body,image_url,href FROM banners WHERE active=TRUE ORDER BY sort_order",
    ),
    serverNow: at.toISOString(),
    hasMore,
    cursor: hasMore ? offset + limit : null,
  };
}

/** IDs only. Check every saved product independently of catalog pages. */
export async function availableFavoriteIds(userId: string, location: Location) {
  await ensureRefundSchema();
  await ensureProductDeletionSchema();
  await ensurePreorderSchema();
  await ensureAutomaticDeliverySlots();
  const now = new Date(),
    settings = await preorderSettings(),
    scope = catalogScope("all", now, settings.enabled);
  return (
    await rows<{ id: string }>(
      `WITH clock AS (SELECT CAST(? AS DATETIME(3)) now_at)
    SELECT DISTINCT p.id FROM clock CROSS JOIN favorites f
    JOIN products p ON p.id=f.product_id JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id
    JOIN daily_menu m ON m.product_id=p.id JOIN kitchen_sessions k ON k.id=m.session_id
    JOIN meal_settings ms ON ms.id=m.meal_id LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
    WHERE f.user_id=? AND c.status='approved' AND u.active=TRUE AND p.active=TRUE AND ${AVAILABLE_MENU_SQL} AND ${scope.sql}
    AND 6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat)))))<=c.radius_km`,
      [
        sqlDate(now),
        userId,
        ...scope.values,
        location.lat,
        location.lng,
        location.lat,
      ],
    )
  ).map((p) => p.id);
}
