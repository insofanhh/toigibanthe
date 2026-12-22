"use client";
import { AnimatedValue } from "./animated-value";
import { useSearchParams } from "next/navigation";
import { cartGroups } from "@/lib/cart";
import { money } from "@/lib/domain";
import { useApp } from "./providers";
import { Link } from "./page-motion";
import { PageTitle, Empty, PortionPicker } from "./app";
import { ScheduleSummary } from "./menu-choice";
import { CheckCircle2, Trash2, ArrowRight } from "lucide-react";
export function CustomerCart() {
  const { cart, clearCart } = useApp(),
    groups = cartGroups(cart),
    params = useSearchParams(),
    picked = params.get("group");
  const selected =
    groups.size === 1
      ? [...groups.keys()][0]
      : picked && groups.has(picked)
        ? picked
        : null;
  const lines = selected ? groups.get(selected) : null,
    subtotal =
      lines?.reduce((sum, l) => sum + l.quantity * l.dish.price, 0) || 0;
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
      <PageTitle
        title="Giỏ hàng"
        subtitle={
          groups.size > 1
            ? groups.size + " nhóm · Thanh toán riêng từng nhóm"
            : cart[0].dish.chefName
        }
        back
      />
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
              <div className="cart-item" key={l.dish.menuId}>
                <Link href={"/dishes/" + l.dish.id}>
                  <img src={l.dish.image} alt={l.dish.name} />
                </Link>
                <div>
                  <Link href={"/dishes/" + l.dish.id}>
                    <strong>{l.dish.name}</strong>
                  </Link>
                  <p>{money(l.dish.price)}</p>
                </div>
                <PortionPicker line={l} />
              </div>
            ))}
            <div className="spread">
              <span>{id === selected ? "Đã chọn nhóm này" : "Chưa chọn"}</span>
              <strong>
                {money(list.reduce((s, l) => s + l.quantity * l.dish.price, 0))}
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
      <p className="muted small">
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
        {selected ? (
          <Link
            href={"/checkout?group=" + encodeURIComponent(selected)}
            className="button"
          >
            Tiếp tục <ArrowRight size={17} />
          </Link>
        ) : (
          <button className="button" disabled>
            Chọn nhóm giao
          </button>
        )}
      </div>
    </div>
  );
}
