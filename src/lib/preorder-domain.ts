import { serviceDate, parseUTC, type MealId } from "./domain";

export function nextServiceDate(now = new Date()) {
  return shiftServiceDate(serviceDate(now), 1);
}
export function shiftServiceDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00+07:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return serviceDate(d);
}
export function displayServiceDate(date: string) {
  return date.split("-").reverse().join("/");
}
export function deliveryTime(value: string) {
  return parseUTC(value).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export const DEFAULT_OPENING: Record<string, string> = {
  breakfast: "06:00",
  lunch: "09:00",
  dinner: "16:00",
  late: "20:00",
};
export type DeliverySlot = {
  id: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  remaining: number;
  enabled: boolean;
};
export type MenuOption = {
  menuId: string;
  meal: MealId;
  price: number;
  originalPrice: number;
  stock: number;
  cutoffAt: string;
  serviceDate: string;
  scheduleId?: string;
  opensAt?: string;
  cancelBefore?: string;
  mode: "PREORDER" | "REGULAR" | "WAITING";
  slots: DeliverySlot[];
};
export type DeliverySelection = {
  deliverySlotId?: string;
  serviceDate?: string;
  expectedPreorder?: boolean;
};
export function scheduleMode(
  date: string,
  opensAt: string,
  cutoffAt: string,
  preorder: boolean,
  now = new Date(),
): MenuOption["mode"] | null {
  const today = serviceDate(now),
    time = now.getTime();
  if (parseUTC(cutoffAt).getTime() <= time) return null;
  if (date === nextServiceDate(now)) return preorder ? "PREORDER" : null;
  if (date !== today && date !== shiftServiceDate(today, -1)) return null;
  return parseUTC(opensAt).getTime() <= time ? "REGULAR" : "WAITING";
}
