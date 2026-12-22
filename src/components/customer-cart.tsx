"use client";
import { useState } from "react";
import { ToppingDetails, ToppingSheet } from "./topping-choice";
import { linePrice, lineKey, roomFor } from "@/lib/cart";
import { useCartAvailability } from "./use-cart-availability";
import { AnimatedValue } from "./animated-value";
import { useSearchParams } from "next/navigation";
import { cartGroups, selectedCartGroup } from "@/lib/cart";
import { money } from "@/lib/domain";
import { useApp } from "./providers";
import { Link } from "./page-motion";
import { PageTitle, Empty, PortionPicker, Notice } from "./app";
import { ScheduleSummary } from "./menu-choice";
import { CheckCircle2, Trash2, ArrowRight } from "lucide-react";
export function CustomerCart() {
  const { cart, clearCart, setQuantity, user, revision, add } = useApp(),
    groups = cartGroups(cart),
    params = useSearchParams(),
    picked = params.get("group");
  const [edit, setEdit] = useState<{ id: string; another?: boolean } | null>(
    () => (params.get("edit") ? { id: params.get("edit")! } : null),
  );
  const editing = cart.find((l) => lineKey(l) === edit?.id);
  const availability = useCartAvailability(cart, user?.id, revision);
  const blocked = (list: typeof cart) =>
    list.some(
      (l) =>
        availability.missing(l).length ||
        availability.unavailableMenuIds.includes(l.dish.menuId),
    );
  const selected = selectedCartGroup(cart, picked);
  const lines = selected ? groups.get(selected) : null,
    subtotal =
      lines?.reduce((sum, l) => sum + l.quantity * linePrice(l), 0) || 0;
  if (!cart.length)
    return (
      <Empty title="Giỏ hàng chưa có món">
        <Link className="button" href="/">
          Chọn món
        </Link>
      </Empty>
    );
  return (
    <div className="user-cart">
      {editing && (
        <ToppingSheet
          dish={editing.dish}
          line={edit?.another ? undefined : editing}
          onClose={() => {
            setEdit(null);
            if (params.has("edit")) {
              const target = new URL(window.location.href);
              target.searchParams.delete("edit");
              window.history.replaceState(window.history.state, "", target);
            }
          }}
        />
      )}
      <PageTitle
        title="Giỏ hàng"
        subtitle={
          groups.size > 1
            ? groups.size + " nhóm · Thanh toán riêng từng nhóm"
            : cart[0].dish.chefName
        }
        back
      />
      {availability.error && (
        <Notice error>
          {availability.error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={availability.retry}
          >
            Thử lại
          </button>
        </Notice>
      )}
      <div className="user-cart-groups">
        {[...groups].map(([id, list]) => (
          <section
            className={
              "panel user-cart-group " + (id === selected ? "selected" : "")
            }
            key={id}
          >
            <div className="spread">
              <Link
                href={"/cart?group=" + encodeURIComponent(id)}
                className="user-cart-heading"
                aria-current={id === selected ? "true" : undefined}
              >
                <span className="user-radio">
                  {id === selected && <CheckCircle2 size={21} />}
                </span>
                <strong>{list[0].dish.chefName}</strong>
              </Link>
              <button
                aria-label={"Xóa nhóm " + list[0].dish.chefName}
                className="icon-button"
                onClick={() => clearCart(id)}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <Link
              className="user-cart-schedule"
              href={"/cart?group=" + encodeURIComponent(id)}
            >
              <ScheduleSummary dish={list[0].dish} />
            </Link>
            {list.map((l) => (
              <div className="cart-item" key={lineKey(l)}>
                <Link href={"/dishes/" + l.dish.id}>
                  <img src={l.dish.image} alt={l.dish.name} />
                </Link>
                <div>
                  <Link href={"/dishes/" + l.dish.id}>
                    <strong>{l.dish.name}</strong>
                  </Link>
                  <ToppingDetails
                    items={l.toppings}
                    plain={list.some(
                      (p) =>
                        p.dish.menuId === l.dish.menuId && p.toppings?.length,
                    )}
                    prices
                  />
                  <p>{money(linePrice(l))}</p>
                  {!!availability.missing(l).length && (
                    <small role="alert" className="top-warning">
                      Đã hết{" "}
                      {availability
                        .missing(l)
                        .map((t) => t.name)
                        .join(", ")}
                    </small>
                  )}
                  {(l.dish.hasToppings || !!l.toppings?.length) &&
                    !availability.unavailableMenuIds.includes(
                      l.dish.menuId,
                    ) && (
                      <div className="top-actions">
                        <button
                          className="text-button top-action"
                          onClick={() => setEdit({ id: lineKey(l) })}
                        >
                          Sửa
                        </button>
                        {!!availability.missing(l).length && (
                          <button
                            className="text-button top-action"
                            onClick={() =>
                              add(
                                l.dish,
                                l.quantity,
                                l.toppings?.filter(
                                  (t) =>
                                    !availability
                                      .missing(l)
                                      .some((m) => m.id === t.id),
                                ),
                                lineKey(l),
                              )
                            }
                          >
                            Bỏ topping hết
                          </button>
                        )}
                        {roomFor(cart, l.dish) > 0 && (
                          <button
                            className="text-button top-action"
                            onClick={() =>
                              setEdit({ id: lineKey(l), another: true })
                            }
                          >
                            Thêm phần khác
                          </button>
                        )}
                      </div>
                    )}
                </div>
                {availability.unavailableMenuIds.includes(l.dish.menuId) ? (
                  <div className="cart-unavailable">
                    <small role="status">{l.dish.name} đã ngừng bán</small>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setQuantity(id, lineKey(l), 0)}
                    >
                      Bỏ món
                    </button>
                  </div>
                ) : (
                  <PortionPicker line={l} />
                )}
              </div>
            ))}
            <div className="spread">
              <span>{id === selected ? "Đã chọn nhóm này" : "Chưa chọn"}</span>
              <strong>
                {money(list.reduce((s, l) => s + l.quantity * linePrice(l), 0))}
              </strong>
            </div>
            {groups.size > 1 && id !== selected && (
              <Link
                href={"/cart?group=" + encodeURIComponent(id)}
                className="text-button"
              >
                Chọn nhóm này
              </Link>
            )}
          </section>
        ))}
      </div>
      <p className="muted small user-cart-fee-note">
        Phí giao và ưu đãi sẽ được tính ở bước xác nhận.
      </p>
      <div className="user-bottom-action">
        <div>
          <small>
            {lines ? lines[0].dish.chefName : "Chọn một nhóm để tiếp tục"}
          </small>
          <strong>
            <AnimatedValue>
              {lines ? money(subtotal) : groups.size + " nhóm giao"}
            </AnimatedValue>
          </strong>
        </div>
        {selected &&
        lines &&
        !blocked(lines) &&
        !availability.checking &&
        !availability.error ? (
          <Link
            href={"/checkout?group=" + encodeURIComponent(selected)}
            className="button"
          >
            Tiếp tục <ArrowRight size={17} />
          </Link>
        ) : (
          <button className="button" disabled>
            {availability.checking
              ? "Đang kiểm tra…"
              : selected && lines && blocked(lines)
                ? lines.some((l) => availability.missing(l).length)
                  ? "Cần sửa topping"
                  : "Cần bỏ món ngừng bán"
                : availability.error
                  ? "Cần kiểm tra lại"
                  : "Chọn nhóm giao"}
          </button>
        )}
      </div>
    </div>
  );
}
