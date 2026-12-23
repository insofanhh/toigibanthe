import { contactPhoneSchema } from "./contact-phone";
import { lineProblem, normalizedName } from "./toppings";
import { z } from "zod";
import { deliveryBandsSchema } from "./delivery-pricing";
export const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const addressSchema = point.extend({
  label: z.string().trim().min(1).max(50),
  address: z.string().trim().min(10).max(500),
  recipient: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(10).max(20),
  isDefault: z.boolean(),
});
export const loginSchema = z.object({
  email: z.email().max(190),
  password: z.string().min(1).max(128),
});
export const signupSchema = loginSchema.extend({
  name: z.string().trim().min(2).max(100),
  password: z.string().min(10, "Mật khẩu cần ít nhất 10 ký tự.").max(128),
  next: z.string().max(1000).optional(),
});
export const deliverySelectionSchema = {
  deliverySlotId: z.string().min(1).max(36).optional(),
  serviceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  expectedPreorder: z.boolean().optional(),
};
export const checkoutSchema = point.extend({
  ...deliverySelectionSchema,
  items: z
    .array(
      z.object({
        menuId: z.string().min(1).max(36),
        lineId: z.string().min(1).max(100).optional(),
        toppingIds: z.array(z.uuid()).max(10).optional(),
        expectedSelection: z.string().length(64).optional(),
        quantity: z
          .number()
          .int()
          .min(1)
          .max(30, "Mỗi món được đặt tối đa 30 phần."),
      }),
    )
    .min(1)
    .max(30)
    .superRefine((items, ctx) => {
      const problem = lineProblem(items);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  address: z.string().trim().min(10, "Nhập địa chỉ giao đầy đủ.").max(500),
  recipient: z.string().trim().min(2).max(100),
  phone: z
    .string()
    .regex(/^(\+84|0)[0-9]{9,10}$/, "Số điện thoại chưa hợp lệ."),
  note: z.string().max(500).optional(),
  voucher: z.string().max(30).optional(),
  idempotencyKey: z.string().min(8).max(100),
  expectedTotal: z.number().int().min(0).optional(),
  expectedDeliveryFee: z.number().int().min(0).optional(),
  analytics: z
    .object({ sessionId: z.uuid(), source: z.string().max(100).default("") })
    .optional(),
});
export const chefSchema = point.extend({
  phone:contactPhoneSchema,
  name: z.string().trim().min(2).max(100),
  bio: z.string().trim().min(10).max(1000),
  address: z.string().trim().min(10).max(500),
  area: z.string().min(2).max(150),
  radiusKm: z.number().min(0.5).max(20),
});
export const kitchenSettingsSchema = point.extend({
  address: z.string().trim().min(10).max(500),
  area: z.string().trim().min(2).max(150),
  radiusKm: z.number().min(0.5).max(20),
  bio: z.string().max(1000),
  deliveryPricing: z
    .discriminatedUnion("enabled", [
      z.object({
        enabled: z.literal(true),
        version: z.number().int().min(0),
        bands: deliveryBandsSchema,
      }),
      z.object({
        enabled: z.literal(false),
        version: z.number().int().min(0),
        bands: deliveryBandsSchema.optional(),
      }),
    ])
    .optional(),
});
export const productSchema = z.object({
  toppingVersion: z.string().length(64).optional(),
  toppings: z
    .array(
      z.object({
        id: z.uuid().optional(),
        name: z
          .string()
          .transform(normalizedName)
          .pipe(z.string().min(1).max(60)),
        price: z.number().int().min(0).max(500000),
        ingredients: z.string().trim().max(250).default(""),
        active: z.boolean().default(true),
      }),
    )
    .max(10)
    .refine(
      (list) =>
        new Set(list.map((t) => t.name.toLowerCase())).size === list.length &&
        new Set(list.flatMap((t) => (t.id ? [t.id] : []))).size ===
          list.filter((t) => t.id).length,
      "Topping bị trùng.",
    )
    .optional(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().min(5).max(1000),
  ingredients: z.string().max(500).default(""),
  price: z.number().int().min(1000).max(2000000),
  imageUrl: z.url().max(1000),
  prepMinutes: z.number().int().min(5).max(180).default(25),
  active: z.boolean().default(true),
});
const menuMealSchema = z.object({
  mealId: z.enum(["breakfast", "lunch", "dinner", "late"]),
  stock: z.number().int().min(0).max(1000),
  salePrice: z.number().int().min(1000).nullable(),
  enabled: z.boolean(),
});
const menuProductSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  productId: z.string().min(1).max(36),
  allowPreorderTomorrow: z.boolean().default(false),
});
export const menuBatchSchema = menuProductSchema.extend({
  meals: z
    .array(menuMealSchema)
    .min(1, "Chọn ít nhất một bữa.")
    .max(4)
    .refine(
      (meals) => new Set(meals.map((m) => m.mealId)).size === meals.length,
      "Bữa bị lặp trong danh sách.",
    ),
});
// Keep existing clients submitting one meal compatible with the batch endpoint.
export const menuSaveSchema = z.union([
  menuBatchSchema,
  menuProductSchema
    .extend(menuMealSchema.shape)
    .transform(({ date, productId, allowPreorderTomorrow, ...meal }) => ({
      date,
      productId,
      allowPreorderTomorrow,
      meals: [meal],
    })),
]);
export const bankSchema = z.object({
  bankBin: z.string().regex(/^\d{6}$/),
  bankName: z.string().min(2).max(100),
  accountNo: z
    .string()
    .regex(/^\d{6,19}$/, "Số tài khoản phải gồm 6–19 chữ số."),
  accountName: z
    .string()
    .trim()
    .min(5)
    .max(50)
    .transform((s) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "D")
        .toUpperCase(),
    )
    .refine(
      (s) => /^[A-Z0-9 ]+$/.test(s),
      "Tên tài khoản dùng chữ không dấu và số.",
    ),
});
