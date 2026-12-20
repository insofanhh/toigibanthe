import { ensurePreorderSchema } from "./preorder-schema";
import { preorderSettings, deliverySlots } from "./preorders";
import {
  scheduleMode,
  nextServiceDate,
  shiftServiceDate,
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
  await ensurePreorderSchema();
  const date = serviceDate();
  const prev = new Date(`${date}T12:00:00+07:00`);
  prev.setUTCDate(prev.getUTCDate() - 1);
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
    `SELECT c.id,c.name,c.bio,c.area,c.avatar_url avatar,c.rating,c.rating_count ratingCount,
      c.completed_orders completedOrders,c.lat,c.lng,c.radius_km radiusKm,
      6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat))))) distance
      FROM chefs c JOIN users u ON u.id=c.user_id
      WHERE c.status='approved' AND u.active=TRUE
      AND EXISTS (
        SELECT 1 FROM kitchen_sessions k JOIN daily_menu m ON m.session_id=k.id
        JOIN products p ON p.id=m.product_id JOIN meal_settings ms ON ms.id=m.meal_id
        LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
        WHERE k.chef_id=c.id AND p.chef_id=c.id AND p.active=TRUE AND ((sm.id IS NULL AND k.is_open=TRUE) OR (sm.state='published' AND sm.opens_at<=UTC_TIMESTAMP(3)))
        AND m.enabled=TRUE AND m.stock>0 AND m.cutoff_at>?
        AND (k.service_date=? OR (k.service_date=? AND ms.day_offset=1))
      )
      HAVING distance<=radiusKm ORDER BY distance,c.id`,
    [
      location.lat,
      location.lng,
      location.lat,
      sqlDate(),
      date,
      serviceDate(prev),
    ],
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
    day?: "today" | "tomorrow";
  } = {},
): Promise<Feed> {
  await ensurePreorderSchema();
  const now = sqlDate(),
    today = serviceDate();
  const date = options.day === "tomorrow" ? nextServiceDate() : today;
  const settings = await preorderSettings();
  const conditions = [
    "c.status='approved'",
    "u.active=TRUE",
    "p.active=TRUE",
    "m.enabled=TRUE",
    "m.stock>0",
    "m.cutoff_at>?",
    options.day === "tomorrow"
      ? "k.service_date=? AND sm.state='published' AND sm.preorder_enabled=TRUE AND ?=TRUE"
      : "((k.service_date=? OR (k.service_date=? AND ms.day_offset=1)) AND ((sm.id IS NULL AND k.is_open=TRUE) OR sm.state='published'))",
  ];
  const values: unknown[] = [
    location.lat,
    location.lng,
    location.lat,
    options.userId || "",
    now,
    date,
    options.day === "tomorrow" ? settings.enabled : shiftServiceDate(today, -1),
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
  if (options.favorite) conditions.push("f.user_id IS NOT NULL");
  if (options.sale)
    conditions.push(
      "ca.active=TRUE AND ca.starts_at<=UTC_TIMESTAMP(3) AND ca.ends_at>UTC_TIMESTAMP(3) AND m.sale_price>0 AND m.sale_price<p.price",
    );
  const offset = options.offset || 0,
    limit = Math.min(options.limit || 60, 100);
  // Paginate distinct products first, then return every meal of those products.
  const data = await rows<any>(
    `WITH candidates AS (
    SELECT p.*,m.id menu_id,m.meal_id,m.stock,m.cutoff_at,m.sale_price,k.service_date,
    sm.id schedule_id,sm.opens_at,sm.cancel_before,sm.preorder_enabled,
    c.name chef_name,c.avatar_url chef_avatar,c.bio,c.area,c.radius_km,
    c.rating chef_rating,c.rating_count chef_rating_count,c.completed_orders,
    6371*ACOS(LEAST(1,GREATEST(-1,COS(RADIANS(?))*COS(RADIANS(c.lat))*COS(RADIANS(c.lng)-RADIANS(?))+SIN(RADIANS(?))*SIN(RADIANS(c.lat))))) distance,
    (ca.active=TRUE AND ca.starts_at<=UTC_TIMESTAMP(3) AND ca.ends_at>UTC_TIMESTAMP(3)) campaign_active,
    (f.user_id IS NOT NULL) liked
    FROM daily_menu m JOIN products p ON p.id=m.product_id JOIN kitchen_sessions k ON k.id=m.session_id
    JOIN chefs c ON c.id=p.chef_id JOIN users u ON u.id=c.user_id JOIN meal_settings ms ON ms.id=m.meal_id
    LEFT JOIN preorder_meals sm ON sm.session_id=k.id AND sm.meal_id=m.meal_id
    LEFT JOIN campaigns ca ON ca.id=m.campaign_id LEFT JOIN favorites f ON f.product_id=p.id AND f.user_id=?
    WHERE ${conditions.join(" AND ")}
  ), nearby AS (SELECT * FROM candidates WHERE distance<=radius_km),
  products_page AS (SELECT id,MIN(distance) distance FROM nearby GROUP BY id ORDER BY distance,id LIMIT ? OFFSET ?)
  SELECT n.* FROM nearby n JOIN products_page page ON page.id=n.id ORDER BY page.distance,page.id,n.cutoff_at,n.menu_id`,
    [...values, limit + 1, offset],
  );
  const slots = await deliverySlots([
    ...new Set(data.map((r) => r.schedule_id).filter(Boolean)),
  ] as string[]);
  const groups = new Map<string, any[]>();
  for (const r of data) {
    if (!groups.has(r.id)) groups.set(r.id, []);
    groups.get(r.id)!.push(r);
  }
  const hasMore = groups.size > limit;
  const selected = [...groups.values()].slice(0, limit);
  const dishes: Dish[] = selected.map((group) => {
    const r = group[0];
    const choices: MenuOption[] = group.map((m) => ({
      menuId: m.menu_id,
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
          ) || "WAITING"
        : "REGULAR",
      slots: slots[m.schedule_id] || [],
    }));
    const choice = [...choices].sort(
      (a, b) =>
        Number(a.mode === "WAITING") - Number(b.mode === "WAITING") ||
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
    [date],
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
    serviceDate: date,
    meals: meals.map((m) => {
      const published = publishedCutoffs.find((s) => s.meal_id === m.id);
      const end = new Date(
        Math.max(
          cutoffAt(date, m.cutoff_time, m.day_offset).getTime(),
          published ? parseUTC(published.cutoff_at).getTime() : 0,
        ),
      );
      return {
        id: m.id,
        name: m.name,
        cutoff: end.toLocaleTimeString("en-GB", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
        }),
        cutoffAt: end.toISOString(),
        disabled: end.getTime() <= Date.now(),
      };
    }),
    campaign,
    banners: await rows(
      "SELECT id,title,body,image_url,href FROM banners WHERE active=TRUE ORDER BY sort_order",
    ),
    serverNow: new Date().toISOString(),
    hasMore,
    cursor: hasMore ? offset + limit : null,
  };
}
