export type Topping = {
  id: string;
  name: string;
  price: number;
  ingredients?: string;
};
export type ToppingChoice = Topping & { available: boolean };
export type ChefTopping = Topping & { active: boolean };
export type OrderLineInput = {
  menuId: string;
  quantity: number;
  lineId?: string;
  toppingIds?: string[];
  expectedSelection?: string;
};
export type PricedLine = OrderLineInput & {
  price: number;
  basePrice?: number;
  toppings?: Topping[];
  selection?: string;
};
export const toppingTotal = (items: Topping[] = []) =>
  items.reduce((s, t) => s + t.price, 0);
export const configurationKey = (menuId: string, ids: string[] = []) =>
  JSON.stringify([menuId, [...ids].sort()]);
export const toppingKey = (items: Topping[] = []) =>
  JSON.stringify(
    [...items]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((t) => [t.id, t.name, t.price, t.ingredients || ""]),
  );
export const normalizedName = (name: string) =>
  name.trim().normalize("NFC").replace(/\s+/g, " ");
export function lineProblem(items: OrderLineInput[]) {
  const keys = new Set<string>(),
    ids = new Set<string>(),
    counts = new Map<string, number>();
  for (const item of items) {
    const toppings = item.toppingIds || [];
    if (new Set(toppings).size !== toppings.length)
      return "Topping bị lặp trong một phần.";
    const key = configurationKey(item.menuId, toppings);
    if (keys.has(key)) return "Món bị lặp trong giỏ.";
    keys.add(key);
    if (item.lineId && ids.has(item.lineId)) return "Dòng giỏ hàng bị trùng.";
    if (item.lineId) ids.add(item.lineId);
    const count = (counts.get(item.menuId) || 0) + item.quantity;
    if (count > 30) return "Mỗi món được đặt tối đa 30 phần.";
    counts.set(item.menuId, count);
  }
  return "";
}
export function menuQuantities(items: OrderLineInput[]) {
  const counts = new Map<string, number>();
  for (const i of items)
    counts.set(i.menuId, (counts.get(i.menuId) || 0) + i.quantity);
  return counts;
}
