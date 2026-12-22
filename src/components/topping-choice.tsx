"use client";
import { useState, useEffect, useRef } from "react";
import { Minus, Plus } from "lucide-react";
import { type Dish, money } from "@/lib/domain";
import {
  type Topping,
  type ToppingChoice,
  toppingTotal,
  toppingKey,
} from "@/lib/toppings";
import { deliveryTime, displayServiceDate } from "@/lib/preorder-domain";
import { lineKey, roomFor, type CartLine } from "@/lib/cart";
import { request, useApp } from "./providers";
import { UserSheet } from "./user-sheet";
import { AnimatedValue } from "./animated-value";
export function ToppingDetails({
  items,
  plain = false,
  prices = false,
}: {
  items?: Topping[];
  plain?: boolean;
  prices?: boolean;
}) {
  return items?.length ? (
    <small className="top-details">
      +{" "}
      {items
        .map(
          (t) =>
            t.name +
            (prices
              ? " (" + (t.price ? money(t.price) : "Miễn phí") + ")"
              : ""),
        )
        .join(", ")}
    </small>
  ) : plain ? (
    <small className="top-details">Không topping</small>
  ) : null;
}
type Response = { stock: number; toppings: ToppingChoice[] };
export function useToppingSelection(menuId?: string, initial: Topping[] = []) {
  const { loadCache } = useApp();
  const [picked, setPicked] = useState(initial),
    [attempt, setAttempt] = useState(0),
    [result, setResult] = useState<{
      key: string;
      data?: Response;
      error?: string;
      blocked?: boolean;
      refreshing?: boolean;
    }>();
  const key = menuId + ":" + attempt;
  useEffect(() => {
    if (!menuId) return;
    let live = true;
    const cacheKey = "menu-toppings:" + menuId;
    const cached = loadCache.read<Response>(cacheKey).data;
    if (cached) setResult({ key, data: cached, refreshing: true });
    const retry = () => {
      if (document.visibilityState === "visible") setAttempt((n) => n + 1);
    };
    request<Response>("menus/" + menuId + "/toppings")
      .then((data) => {
        if (live) {
          loadCache.set(cacheKey, data);
          setResult({ key, data });
        }
      })
      .catch((e) => {
        if (live)
          setResult({
            key,
            error:
              e.status === 409 || e.status === 404
                ? e.message
                : "Chưa tải được topping.",
            blocked: e.status === 409 || e.status === 404,
          });
      });
    document.addEventListener("visibilitychange", retry);
    window.addEventListener("focus", retry);
    window.addEventListener("tgbd:catalog-changed", retry);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", retry);
      window.removeEventListener("focus", retry);
      window.removeEventListener("tgbd:catalog-changed", retry);
    };
  }, [menuId, key, loadCache]);
  const current = result?.key === key ? result : undefined;
  const choices = current?.data?.toppings || [];
  const items = [
    ...choices,
    ...picked
      .filter((t) => !choices.some((x) => x.id === t.id))
      .map((t) => ({ ...t, available: false })),
  ].sort((a, b) => Number(b.available) - Number(a.available));
  const selected = items.filter((t) => picked.some((p) => p.id === t.id));
  const missing = selected.some((t) => !t.available);
  return {
    menuId,
    items,
    selected,
    stock: current?.data?.stock,
    error: current?.error,
    blocked: current?.blocked,
    loading: !!menuId && !current,
    valid: menuId
      ? !!current?.data && !current.refreshing && !missing
      : !picked.length,
    missing,
    changed: toppingKey(picked) !== toppingKey(selected),
    retry: () => setAttempt((n) => n + 1),
    toggle: (t: ToppingChoice) =>
      setPicked((old) =>
        old.some((x) => x.id === t.id)
          ? old.filter((x) => x.id !== t.id)
          : [...old, t],
      ),
  };
}
export function ToppingFields({
  state: s,
  quantity,
  scroll = false,
}: {
  state: ReturnType<typeof useToppingSelection>;
  quantity: number;
  scroll?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (scroll && s.menuId && !s.loading)
      ref.current?.scrollIntoView({ block: "start" });
  }, [s.menuId, s.loading, scroll]);
  if (!s.menuId) return null;
  return (
    <section className="top-fields" ref={ref}>
      <div className="spread">
        <strong>Thêm topping</strong>
        <small>Không bắt buộc</small>
      </div>
      {quantity > 1 && <small>Áp dụng cho cả {quantity} phần</small>}
      {s.loading ? (
        <p role="status">Đang tải topping…</p>
      ) : s.error ? (
        <p role="alert">
          {s.error}{" "}
          <button className="text-button" onClick={s.retry}>
            Thử lại
          </button>
        </p>
      ) : (
        <>
          {!s.items.length && <small>Không có topping cho bữa này.</small>}
          {s.items.map((t) => {
            const checked = s.selected.some((p) => p.id === t.id);
            return (
              <label className="top-option" key={t.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!t.available && !checked}
                  onChange={() => s.toggle(t)}
                />
                <span>
                  {t.name}
                  {t.ingredients && <small>{t.ingredients}</small>}
                </span>
                <strong>
                  {!t.available
                    ? "Hết"
                    : t.price
                      ? "+" + money(t.price)
                      : "Miễn phí"}
                </strong>
              </label>
            );
          })}
          {s.missing ? (
            <p role="alert" className="top-warning">
              Bỏ topping đã hết để tiếp tục.
            </p>
          ) : (
            s.changed && (
              <p role="status">
                Topping đã thay đổi. Kiểm tra lại tên và giá trước khi lưu.
              </p>
            )
          )}
        </>
      )}
    </section>
  );
}
export function ToppingSheet({
  dish,
  line,
  initial,
  onClose,
}: {
  dish: Dish;
  line?: CartLine;
  initial?: Topping[];
  onClose: () => void;
}) {
  const { cart, add } = useApp(),
    [qty, setQty] = useState(line?.quantity || 1);
  const s = useToppingSelection(dish.menuId, line?.toppings || initial);
  const editing = line ? lineKey(line) : undefined,
    updated = { ...dish, stock: s.stock ?? dish.stock },
    limit = roomFor(cart, updated, editing);
  const plain = !!s.error && !s.blocked && !s.selected.length;
  return (
    <UserSheet title={dish.name} onClose={onClose}>
      <div className="user-sheet-content">
        <p>
          {money(dish.price)} / phần
          {dish.deliveryStartsAt && dish.deliveryEndsAt && (
            <small className="top-details">
              {dish.serviceDate && displayServiceDate(dish.serviceDate)} ·{" "}
              {deliveryTime(dish.deliveryStartsAt)}–
              {deliveryTime(dish.deliveryEndsAt)}
            </small>
          )}
        </p>
        <ToppingFields state={s} quantity={qty} />
      </div>
      <div className="user-sheet-footer">
        <div className="spread">
          <strong>Số phần</strong>
          <div className="user-quantity">
            <button
              aria-label="Bớt một phần"
              disabled={qty <= 1}
              onClick={() => setQty(qty - 1)}
            >
              <Minus size={17} />
            </button>
            <span>{qty}</span>
            <button
              aria-label="Thêm một phần"
              disabled={qty >= limit}
              onClick={() => setQty(qty + 1)}
            >
              <Plus size={17} />
            </button>
          </div>
        </div>
        {qty > limit && (
          <p className="top-warning" role="alert">
            Còn {limit} suất ngoài các phần khác trong giỏ.
          </p>
        )}
        <button
          className="button menu-choice-submit"
          disabled={qty > limit || (!plain && !s.valid)}
          onClick={() => {
            if (add(updated, qty, s.selected, editing)) onClose();
          }}
        >
          {plain
            ? "Tiếp tục không topping"
            : line
              ? "Cập nhật"
              : "Thêm vào giỏ"}{" "}
          ·{" "}
          <AnimatedValue>
            {money(qty * (dish.price + toppingTotal(s.selected)))}
          </AnimatedValue>
        </button>
      </div>
    </UserSheet>
  );
}
