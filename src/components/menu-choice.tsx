"use client";
import { useEffect, useState } from "react";
import { menuOptionMode, catalogLabel } from "@/lib/menu-availability";
import { CalendarDays, Clock, Minus, Plus } from "lucide-react";
import { useApp } from "./providers";
import { AnimatedValue } from "./animated-value";
import { ToppingFields, useToppingSelection } from "./topping-choice";
import { type Topping, toppingTotal } from "@/lib/toppings";
import { roomFor } from "@/lib/cart";
import { UserSheet } from "./user-sheet";
import {
  MEAL_NAMES,
  money,
  parseUTC,
  serviceDate,
  type Dish,
} from "@/lib/domain";
import {
  deliveryTime,
  deliverySlotAvailable,
  deliverySlotDeadline,
  displayServiceDate,
  type MenuOption,
  type DeliverySlot,
} from "@/lib/preorder-domain";
export function dishHref(dish: Dish) {
  return `/dishes/${dish.id}`;
}
export function MenuChoice({
  dish,
  open,
  initial,
  onClose,
}: {
  dish: Dish;
  open: boolean;
  initial?: Topping[];
  onClose: () => void;
}) {
  return open ? (
    <DeliveryChoice initial={initial} dish={dish} onClose={onClose} />
  ) : null;
}
function DeliveryChoice({
  dish,
  initial,
  onClose,
}: {
  dish: Dish;
  initial?: Topping[];
  onClose: () => void;
}) {
  const { cart, add, serverDate, serverNow } = useApp();
  const [now, setNow] = useState(serverNow()),
    [selection, setSelection] = useState(""),
    [quantity, setQuantity] = useState(1);
  const choices = (dish.options || []).flatMap((o) =>
    menuOptionMode(o, new Date(now)) === "PREORDER"
      ? [{ ...o, mode: "PREORDER" as const }]
      : [],
  );
  const dates = [...new Set(choices.map((o) => o.serviceDate))].sort();
  const [day, setDay] = useState(() => dates[0] || "");
  const activeDate = dates.includes(day) ? day : dates[0];
  const [expanded, setExpanded] = useState("");
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [serverNow]);
  const items = choices.flatMap<{
    key: string;
    option: MenuOption;
    slot: DeliverySlot | undefined;
  }>((option) =>
    option.scheduleId
      ? option.slots.map((slot) => ({
          key: option.menuId + ":" + slot.id,
          option,
          slot,
        }))
      : [{ key: option.menuId, option, slot: undefined }],
  );
  const available = (item: (typeof items)[number]) =>
    item.option.stock > 0 &&
    parseUTC(item.option.cutoffAt).getTime() > now &&
    (!item.slot || deliverySlotAvailable(item.slot, now));
  const selected = items.find((i) => i.key === selection);
  const groups = Object.entries(MEAL_NAMES)
    .map(([meal, label]) => ({
      meal,
      label,
      items: items.filter(
        (i) => i.option.serviceDate === activeDate && i.option.meal === meal,
      ),
    }))
    .filter((g) => g.items.length);
  const activeMeal = groups.some((g) => g.meal === expanded)
    ? expanded
    : groups.find((g) => g.items.some(available))?.meal || groups[0]?.meal;
  const hasChoices = choices.some((o) => o.hasToppings) || !!initial?.length;
  const toppings = useToppingSelection(
    hasChoices ? selected?.option.menuId : undefined,
    initial,
  );
  const max = selected
    ? roomFor(cart, {
        ...dish,
        ...selected.option,
        stock: toppings.stock ?? selected.option.stock,
        deliverySlotId: selected.slot?.id,
      })
    : 30;
  const plain =
    !!toppings.error && !toppings.blocked && !toppings.selected.length;
  const valid = toppings.valid || plain;
  function choose() {
    if (!selected || !available(selected) || quantity > max) return;
    if (
      valid &&
      add(
        {
          ...dish,
          ...selected.option,
          options: undefined,
          stock: toppings.stock ?? selected.option.stock,
          deliverySlotId: selected.slot?.id,
          deliveryStartsAt: selected.slot?.startsAt,
          deliveryEndsAt: selected.slot?.endsAt,
        },
        quantity,
        toppings.selected,
      )
    )
      onClose();
  }
  return (
    <UserSheet title="Chọn giờ giao" onClose={onClose}>
      <div className="user-sheet-content">
        <p className="muted">
          {dish.name} · {dish.chefName}
        </p>
        {dates.length > 1 ? (
          <div className="user-tabs" aria-label="Ngày giao">
            {dates.map((date) => (
              <button
                key={date}
                className={date === activeDate ? "selected" : ""}
                aria-pressed={date === activeDate}
                onClick={() => {
                  setDay(date);
                  setSelection("");
                  setExpanded("");
                }}
              >
                {date === serverDate ? "Hôm nay" : "Ngày mai"}
                <small>{displayServiceDate(date)}</small>
              </button>
            ))}
          </div>
        ) : (
          <p className="user-date">
            <CalendarDays size={16} />
            {activeDate === serverDate ? "Hôm nay" : "Ngày mai"} ·{" "}
            {activeDate && displayServiceDate(activeDate)}
          </p>
        )}
        {groups.map((group) => {
          const option = group.items[0].option,
            expanded = group.meal === activeMeal,
            remaining = group.items.filter(available).length;
          return (
            <section className="user-meal-choice" key={group.meal}>
              <button
                className="user-meal-heading"
                aria-expanded={expanded}
                onClick={() => {
                  setExpanded(group.meal);
                  if (selected?.option.meal !== group.meal) setSelection("");
                }}
              >
                <strong>{group.label}</strong>
                <span>{money(option.price)} / suất</span>
              </button>
              <p className="muted small">
                Còn {option.stock} suất cho cả bữa
                {!expanded && " · " + remaining + " khung còn nhận"}
              </p>
              {expanded && (
                <div
                  className="delivery-slot-options"
                  role="radiogroup"
                  aria-label={group.label}
                >
                  {group.items.map((item) => {
                    const okay = available(item),
                      reason = !item.slot?.enabled
                        ? "Ngừng nhận"
                        : item.slot &&
                            parseUTC(
                              deliverySlotDeadline(item.slot),
                            ).getTime() <= now
                          ? "Đã quá giờ"
                          : !okay
                            ? "Đã đủ đơn"
                            : "";
                    return (
                      <label
                        key={item.key}
                        className={`delivery-slot-option ${selection === item.key ? "selected" : ""} ${!okay ? "unavailable" : ""}`}
                      >
                        <input
                          type="radio"
                          name="delivery-choice"
                          value={item.key}
                          checked={selection === item.key}
                          disabled={!okay}
                          onChange={() => {
                            setSelection(item.key);
                            setQuantity((q) =>
                              Math.min(
                                q,
                                Math.max(1, Math.min(30, item.option.stock)),
                              ),
                            );
                          }}
                        />
                        <span>
                          <strong>
                            {item.slot
                              ? deliveryTime(item.slot.startsAt) +
                                "–" +
                                deliveryTime(item.slot.endsAt)
                              : "Theo thời gian chuẩn bị"}
                          </strong>
                          {item.slot &&
                            serviceDate(parseUTC(item.slot.startsAt)) !==
                              activeDate && (
                              <small>
                                {displayServiceDate(
                                  serviceDate(parseUTC(item.slot.startsAt)),
                                )}
                              </small>
                            )}
                          {!okay && <small>{reason}</small>}
                          {okay && item.slot && !item.slot.automatic && (
                            <small>
                              Còn {item.slot.remaining} đơn trong khung
                            </small>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
        <ToppingFields state={toppings} quantity={quantity} scroll />
        {!dates.length && (
          <p role="status">
            Món hoặc khung giao đã ngừng nhận. Hãy chọn món khác.
          </p>
        )}
      </div>
      <div className="user-sheet-footer">
        <div className="spread">
          <strong>Số lượng</strong>
          <div className="user-quantity">
            <button
              aria-label="Bớt một phần"
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => q - 1)}
            >
              <Minus size={17} />
            </button>
            <input
              aria-label="Số lượng món"
              type="number"
              min={1}
              max={max}
              value={quantity}
              onChange={(e) =>
                setQuantity(
                  Math.max(1, Math.min(max, Number(e.target.value) || 1)),
                )
              }
            />
            <button
              aria-label="Thêm một phần"
              disabled={quantity >= max}
              onClick={() => setQuantity((q) => q + 1)}
            >
              <Plus size={17} />
            </button>
          </div>
        </div>
        {selected && (
          <div className="user-choice-summary">
            <Clock size={16} />
            {displayServiceDate(selected.option.serviceDate)} ·{" "}
            {selected.slot
              ? deliveryTime(selected.slot.startsAt) +
                "–" +
                deliveryTime(selected.slot.endsAt)
              : "Theo thời gian chuẩn bị"}
          </div>
        )}
        {selected?.option.cancelBefore && (
          <p className="small muted">
            {parseUTC(selected.option.cancelBefore).getTime() > now
              ? "Hủy trước " +
                deliveryTime(selected.option.cancelBefore) +
                " ngày " +
                displayServiceDate(
                  serviceDate(parseUTC(selected.option.cancelBefore)),
                )
              : "Đã qua hạn tự hủy sau thanh toán."}
          </p>
        )}
        {selected && !available(selected) && (
          <p className="notice error" role="alert">
            Khung đã ngừng nhận. Chọn khung khác.
          </p>
        )}
        <button
          className="button menu-choice-submit"
          disabled={
            !selected || !available(selected) || quantity > max || !valid
          }
          onClick={choose}
        >
          {selected ? (
            quantity > max ? (
              "Không đủ suất"
            ) : (
              <>
                {plain ? "Tiếp tục không topping · " : "Thêm vào giỏ · "}
                <AnimatedValue>
                  {money(
                    (selected.option.price + toppingTotal(toppings.selected)) *
                      quantity,
                  )}
                </AnimatedValue>
              </>
            )
          ) : (
            "Chọn giờ để thêm món"
          )}
        </button>
      </div>
    </UserSheet>
  );
}
export function ScheduleSummary({
  dish,
  hideSlot = false,
}: {
  dish: Dish;
  hideSlot?: boolean;
}) {
  const { serverNow, serverDate } = useApp();
  if (!dish.serviceDate) return null;
  if (dish.options)
    return (
      <div className="schedule-summary">
        <span>
          <CalendarDays size={15} />
          {
            catalogLabel(
              dish.options.map((o) => ({
                ...o,
                mode: menuOptionMode(o, new Date(serverNow())) || "WAITING",
              })),
              serverDate,
            ).label
          }
        </span>
        {dish.options.some(
          (o) => menuOptionMode(o, new Date(serverNow())) === "PREORDER",
        ) && <span>Bấm Đặt trước để chọn bữa và khung giao.</span>}
      </div>
    );
  return (
    <div className="schedule-summary">
      <span>
        <CalendarDays size={15} />
        {dish.mode === "PREORDER" ? "Đặt trước · " : ""}
        {displayServiceDate(dish.serviceDate)}
      </span>
      {dish.deliveryStartsAt &&
        serviceDate(parseUTC(dish.deliveryStartsAt)) !== dish.serviceDate && (
          <span>
            Ngày giao:{" "}
            {displayServiceDate(serviceDate(parseUTC(dish.deliveryStartsAt)))}
          </span>
        )}
      {!hideSlot &&
        dish.mode === "PREORDER" &&
        dish.deliveryStartsAt &&
        dish.deliveryEndsAt && (
          <span>
            <Clock size={15} />
            {MEAL_NAMES[dish.meal]} · {deliveryTime(dish.deliveryStartsAt)}–
            {deliveryTime(dish.deliveryEndsAt)}
          </span>
        )}
      {dish.mode !== "PREORDER" && (
        <span>
          <Clock size={15} /> Giao theo thời gian chuẩn bị
        </span>
      )}
    </div>
  );
}
