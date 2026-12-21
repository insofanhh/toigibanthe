import type { Dish } from "./domain";

export type CartLine = { dish: Dish; quantity: number; groupId: string };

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

// Carts saved before grouped checkout had exactly one delivery.
export function restoreCart(saved: CartLine[]) {
  return saved.map((line) => ({
    ...line,
    groupId: line.groupId || "legacy",
    quantity: Math.min(line.quantity, 30),
  }));
}
export function addLine(
  cart: CartLine[],
  dish: Dish,
  quantity: number,
  newId: string,
) {
  const groupId =
    cart.find((line) => sameDelivery(line.dish, dish))?.groupId ?? newId;
  const existing = cart.find(
    (line) => line.groupId === groupId && line.dish.menuId === dish.menuId,
  );
  if ((existing?.quantity ?? 0) + quantity > maxPortions(dish.stock))
    return cart;
  return existing
    ? cart.map((line) =>
        line === existing
          ? { groupId, dish, quantity: line.quantity + quantity }
          : line,
      )
    : [...cart, { groupId, dish, quantity }];
}
