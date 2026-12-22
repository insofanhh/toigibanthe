import type { Dish } from "./domain";

import {
  configurationKey,
  toppingTotal,
  type Topping,
  type PricedLine,
} from "./toppings";
export type CartLine = {
  dish: Dish;
  quantity: number;
  groupId: string;
  lineId?: string;
  toppings?: Topping[];
};
export const linePrice = (line: CartLine) =>
  line.dish.price + toppingTotal(line.toppings);
export const lineKey = (line: CartLine) => line.lineId || line.dish.menuId;
export const quoteFor = (line: CartLine, items?: PricedLine[]) =>
  items?.find((i) =>
    i.lineId ? i.lineId === lineKey(line) : i.menuId === line.dish.menuId,
  );
export const orderInput = (line: CartLine) => ({
  menuId: line.dish.menuId,
  lineId: lineKey(line),
  quantity: line.quantity,
  toppingIds: (line.toppings || []).map((t) => t.id).sort(),
});
export function roomFor(cart: CartLine[], dish: Dish, editing?: string) {
  return Math.max(
    0,
    maxPortions(dish.stock) -
      cart
        .filter(
          (l) =>
            l.dish.menuId === dish.menuId &&
            sameDelivery(l.dish, dish) &&
            (!editing || lineKey(l) !== editing),
        )
        .reduce((s, l) => s + l.quantity, 0),
  );
}

export function sameDelivery(a: Dish, b: Dish) {
  return (
    a.chefId === b.chefId &&
    a.serviceDate === b.serviceDate &&
    a.meal === b.meal &&
    a.cutoffAt === b.cutoffAt &&
    a.deliverySlotId === b.deliverySlotId &&
    a.mode === b.mode
  );
}
export const maxPortions = (stock: number) => Math.max(0, Math.min(stock, 30));

export function cartGroups(cart: CartLine[]) {
  const groups = new Map<string, CartLine[]>();
  for (const line of cart) {
    const group = groups.get(line.groupId);
    if (group) group.push(line);
    else groups.set(line.groupId, [line]);
  }
  return groups;
}

/** An explicit group that disappeared must never silently select another delivery. */
export function selectedCartGroup(cart: CartLine[], picked: string | null) {
  const groups = cartGroups(cart);
  if (picked) return groups.has(picked) ? picked : null;
  return groups.size === 1 ? [...groups.keys()][0] : null;
}

// Carts saved before grouped checkout had exactly one delivery.
export function restoreCart(saved: CartLine[]) {
  return saved.map((line, index) => ({
    ...line,
    lineId: line.lineId || "legacy-" + index + "-" + line.dish.menuId,
    groupId: line.groupId || "legacy",
    quantity: Math.min(line.quantity, 30),
  }));
}
export function addLine(
  cart: CartLine[],
  dish: Dish,
  quantity: number,
  newId: string,
  toppings: Topping[] = [],
  editing?: string,
) {
  const original = editing
    ? cart.find((l) => lineKey(l) === editing)
    : undefined;
  if (
    editing &&
    (!original ||
      original.dish.menuId !== dish.menuId ||
      !sameDelivery(original.dish, dish))
  )
    return cart;
  if (quantity < 1 || quantity > roomFor(cart, dish, editing)) return cart;
  const groupId =
    original?.groupId ??
    cart.find((l) => sameDelivery(l.dish, dish))?.groupId ??
    newId;
  const key = configurationKey(
    dish.menuId,
    toppings.map((t) => t.id),
  );
  const same = cart.find(
    (l) =>
      l !== original &&
      l.groupId === groupId &&
      configurationKey(
        l.dish.menuId,
        l.toppings?.map((t) => t.id),
      ) === key,
  );
  const next = {
    groupId,
    lineId: same?.lineId || original?.lineId || newId,
    dish,
    quantity: quantity + (same?.quantity || 0),
    toppings,
  };
  if (same)
    return cart
      .filter((l) => l !== original)
      .map((l) => (l === same ? next : l));
  if (original) return cart.map((l) => (l === original ? next : l));
  if (cart.filter((l) => l.groupId === groupId).length >= 30) return cart;
  return [...cart, next];
}
