import { z } from "zod";
export function normalizePhone(value: string) {
  return value.trim().replace(/[\s().-]/g, "");
}
export function contactPhone(value: unknown) {
  const p = typeof value === "string" ? normalizePhone(value) : "";
  return /^(\+84|0)[0-9]{9,10}$/.test(p) ? p : null;
}
export const contactPhoneSchema = z
  .string()
  .trim()
  .transform(normalizePhone)
  .pipe(
    z
      .string()
      .regex(/^(\+84|0)[0-9]{9,10}$/, "Nhập số điện thoại liên hệ hợp lệ."),
  );
