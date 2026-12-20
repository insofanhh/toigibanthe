"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { menuOptionMode, catalogLabel } from "@/lib/menu-availability";
import { CalendarDays, Clock, X } from "lucide-react";
import { useApp } from "./providers";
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
  shiftServiceDate,
  type MenuOption,
  type DeliverySlot,
} from "@/lib/preorder-domain";

export function dishHref(dish: Dish) {
  return `/dishes/${dish.id}`;
}
export function MenuChoice({
  dish,
  open,
  onClose,
}: {
  dish: Dish;
  open: boolean;
  onClose: () => void;
}) {
  const { add, serverDate, serverNow } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(false);
  const [selection, setSelection] = useState("");
  const [now, setNow] = useState(Date.now());
  const [quantity, setQuantity] = useState(1);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open || !mounted) return;
    setSelection("");
    setQuantity(1);
    setNow(serverNow());
    const scrollY = window.scrollY;
    const original = {
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    dialog.current?.showModal();
    dialog.current
      ?.querySelector<HTMLButtonElement>(".icon-button")
      ?.focus({ preventScroll: true });
    const interval = setInterval(() => setNow(serverNow()), 1000);
    return () => {
      clearInterval(interval);
      dialog.current?.close();
      Object.assign(document.body.style, original);
      window.scrollTo({ top: scrollY, behavior: "instant" });
    };
  }, [open, mounted, serverNow]);
  const choices = (dish.options || []).flatMap((o) => {
    const mode = menuOptionMode(o, new Date(now));
    return mode === "PREORDER" &&
      o.serviceDate === shiftServiceDate(serverDate, 1)
      ? [{ ...o, mode }]
      : [];
  });
  const dates = [...new Set(choices.map((o) => o.serviceDate))].sort();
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
  const selected = items.find((i) => i.key === selection);
  const available = (item: (typeof items)[number]) =>
    item.option.mode !== "WAITING" &&
    item.option.stock > 0 &&
    parseUTC(item.option.cutoffAt).getTime() > now &&
    (!item.slot || deliverySlotAvailable(item.slot, now));
  function choose() {
    if (!selected || !available(selected)) return;
    const { option, slot } = selected;
    const value: Dish = {
      ...dish,
      ...option,
      options: undefined,
      deliverySlotId: slot?.id,
      deliveryStartsAt: slot?.startsAt,
      deliveryEndsAt: slot?.endsAt,
    };
    // The provider validates/updates the cart as one operation, avoiding repeated confirmations.
    add(value, quantity);
    onClose();
  }
  return (
    mounted &&
    createPortal(
      <dialog
        ref={dialog}
        className="reviews-dialog menu-choice-dialog"
        aria-label={`Chọn lịch giao ${dish.name}`}
        onClose={onClose}
        onCancel={onClose}
      >
        <div className="sheet-header">
          <h2>{dish.name}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng chọn lịch giao"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="menu-choice-content">
          <p className="schedule-date">
            <CalendarDays size={16} />
            Ngày giao:{" "}
            <strong>
              {displayServiceDate(shiftServiceDate(serverDate, 1))}
            </strong>
          </p>
          <p className="muted small">
            Chọn bữa và khung giờ giao ngày mai. Ngày giao không thể thay đổi.
          </p>
          <div className="menu-choice-meals">
            {dates.map((date) => (
              <section className="menu-choice-date" key={date}>
                <h3>
                  {date === serverDate
                    ? "Hôm nay"
                    : date === shiftServiceDate(serverDate, 1)
                      ? "Đặt trước · Ngày mai"
                      : "Quẩy đêm"}{" "}
                  · {displayServiceDate(date)}
                </h3>
                {Object.entries(MEAL_NAMES).map(([meal, label]) => {
                  const group = items.filter(
                    (i) =>
                      i.option.serviceDate === date && i.option.meal === meal,
                  );
                  if (!group.length) return null;
                  return (
                    <fieldset key={meal}>
                      <legend>{label}</legend>
                      <div className="delivery-slot-options">
                        {group.map((item) => (
                          <label
                            key={item.key}
                            className={`delivery-slot-option ${selection === item.key ? "selected" : ""} ${!available(item) ? "unavailable" : ""}`}
                          >
                            <input
                              type="radio"
                              name="delivery-choice"
                              value={item.key}
                              checked={selection === item.key}
                              disabled={!available(item)}
                              onChange={() => setSelection(item.key)}
                            />
                            <span>
                              <strong>
                                {item.slot
                                  ? `${deliveryTime(item.slot.startsAt)}–${deliveryTime(item.slot.endsAt)}`
                                  : "Giao theo thời gian chuẩn bị"}
                              </strong>
                              {item.slot &&
                                serviceDate(parseUTC(item.slot.startsAt)) !==
                                  date && (
                                  <small>
                                    Ngày giao:{" "}
                                    {displayServiceDate(
                                      serviceDate(parseUTC(item.slot.startsAt)),
                                    )}
                                  </small>
                                )}
                              <small>
                                {money(item.option.price)} ·{" "}
                                {item.option.mode === "WAITING"
                                  ? `Mở bán ${deliveryTime(item.option.opensAt!)}`
                                  : item.slot && !item.slot.enabled
                                    ? "Ngừng nhận"
                                    : item.slot &&
                                        parseUTC(
                                          deliverySlotDeadline(item.slot),
                                        ).getTime() <= now
                                      ? "Đã quá giờ giao"
                                      : item.slot &&
                                          !item.slot.automatic &&
                                          !item.slot.remaining
                                        ? "Đã đủ đơn"
                                        : `Còn ${item.option.stock} suất`}
                              </small>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </section>
            ))}
            {!dates.length && (
              <p role="status">
                Món hoặc khung giao đã ngừng nhận. Vui lòng chọn món khác.
              </p>
            )}
          </div>
          <label className="field">
            <span>Số lượng</span>
            <input
              aria-label="Số lượng món"
              type="number"
              min={1}
              max={Math.min(30, selected?.option.stock || 30)}
              value={quantity}
              onChange={(e) =>
                setQuantity(
                  Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                )
              }
            />
          </label>
        </div>
        <button
          type="button"
          className="button menu-choice-submit"
          disabled={
            !selected ||
            !available(selected) ||
            quantity > selected.option.stock
          }
          onClick={choose}
        >
          <Clock size={16} />
          Đặt trước
          {selected ? ` · ${money(selected.option.price * quantity)}` : ""}
        </button>
      </dialog>,
      document.body,
    )
  );
}
export function ScheduleSummary({ dish }: { dish: Dish }) {
  const { serverNow } = useApp();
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
            ).label
          }
        </span>
        {dish.options.some(
          (o) => menuOptionMode(o, new Date(serverNow())) === "PREORDER",
        ) && <span>Bấm Đặt trước để chọn bữa và khung giao ngày mai.</span>}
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
      {dish.mode === "PREORDER" &&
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
