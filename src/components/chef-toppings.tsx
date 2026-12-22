"use client";
import { useState, useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { normalizedName, type ToppingChoice } from "@/lib/toppings";
import { displayServiceDate } from "@/lib/preorder-domain";
import { ChefSheet } from "./chef-sheet";
import { post } from "./providers";
export type DraftTopping = {
  id?: string;
  name: string;
  price: number | string;
  ingredients?: string;
  active: boolean;
};
function nameIssue(list: DraftTopping[], t: DraftTopping) {
  const name = normalizedName(t.name).toLowerCase();
  if (!name) return "Nhập tên topping.";
  if (name.length > 60) return "Tên topping tối đa 60 ký tự.";
  if (
    list.filter((x) => normalizedName(x.name).toLowerCase() === name).length > 1
  )
    return "Tên topping bị trùng.";
}
function priceIssue(t: DraftTopping) {
  if (!/^\d+$/.test(String(t.price)) || Number(t.price) > 500000)
    return "Nhập giá nguyên từ 0 đến 500.000đ.";
}
export function ToppingEditor({
  list,
  change,
}: {
  list: DraftTopping[];
  change: (list: DraftTopping[]) => void;
}) {
  const section = useRef<HTMLDetailsElement>(null);
  const update = (i: number, patch: Partial<DraftTopping>) =>
    change(list.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="top-editor">
      <details
        ref={section}
        onInvalidCapture={() => {
          if (section.current) section.current.open = true;
        }}
      >
        <summary>
          Topping · {list.filter((t) => t.active).length} đang bán
        </summary>
        {list.length > 0 && (
          <small>Áp dụng cho mọi bữa. Báo hết từng bữa trong Thực đơn.</small>
        )}
        {list.map((t, i) => (
          <div className="top-draft" key={t.id || i}>
            <div className="top-pair">
              <label>
                Tên topping
                <input
                  aria-label={"Tên topping " + (i + 1)}
                  value={t.name}
                  maxLength={60}
                  required
                  ref={(el) => {
                    el?.setCustomValidity(nameIssue(list, t) || "");
                  }}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
              </label>
              <label>
                Giá (đ)
                <input
                  aria-label={"Giá topping " + (i + 1)}
                  inputMode="numeric"
                  required
                  ref={(el) => {
                    el?.setCustomValidity(priceIssue(t) || "");
                  }}
                  value={t.price}
                  onChange={(e) => update(i, { price: e.target.value })}
                />
              </label>
              <button
                className="icon-button"
                type="button"
                aria-label={"Bỏ topping " + (t.name || i + 1)}
                onClick={() => change(list.filter((_, j) => i !== j))}
              >
                <Trash2 size={17} />
              </button>
            </div>
            {(t.name || t.price !== "") &&
              (nameIssue(list, t) || priceIssue(t)) && (
                <small className="top-warning">
                  {nameIssue(list, t) || priceIssue(t)}
                </small>
              )}
            <div className="spread">
              <label className="label-checkbox">
                <input
                  type="checkbox"
                  checked={t.active}
                  onChange={(e) => update(i, { active: e.target.checked })}
                />
                Đang bán
              </label>
              {String(t.price) === "0" && <small>Miễn phí</small>}
            </div>
            <details>
              <summary>Thành phần / dị ứng</summary>
              <input
                aria-label={"Dị ứng topping " + (i + 1)}
                maxLength={250}
                value={t.ingredients || ""}
                onChange={(e) => update(i, { ingredients: e.target.value })}
              />
            </details>
          </div>
        ))}
      </details>
      {list.length < 10 ? (
        <button
          type="button"
          className="text-button top-action"
          onClick={() => {
            if (section.current) section.current.open = true;
            change([...list, { name: "", price: "", active: true }]);
            requestAnimationFrame(() =>
              section.current
                ?.querySelectorAll<HTMLInputElement>(
                  ".top-pair label:first-child input",
                )
                [list.length]?.focus(),
            );
          }}
        >
          <Plus size={16} /> Thêm topping
        </button>
      ) : (
        <small>Tối đa 10 topping</small>
      )}
    </div>
  );
}
export function MealToppings({
  item,
  meal,
  date,
  reload,
}: {
  item: { id: string; name: string; toppings?: ToppingChoice[] };
  meal: { name: string; disabled: boolean };
  date: string;
  reload: () => void;
}) {
  const [open, setOpen] = useState(false),
    [pending, setPending] = useState<string>(),
    [retry, setRetry] = useState<{ t: ToppingChoice; message: string }>(),
    [list, setList] = useState<ToppingChoice[]>([]);
  if (!item.toppings?.length) return null;
  async function toggle(t: ToppingChoice) {
    if (pending) return;
    const before = list;
    setRetry(undefined);
    setPending(t.id);
    setList(
      list.map((x) => (x.id === t.id ? { ...x, available: !x.available } : x)),
    );
    try {
      await post(
        "chef/menu/" + item.id + "/toppings",
        { toppingId: t.id, available: !t.available },
        "PATCH",
      );
      reload();
    } catch (e) {
      setList(before);
      setRetry({ t, message: (e as Error).message });
    } finally {
      setPending(undefined);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={meal.disabled}
        className="text-button top-action"
        onClick={() => {
          setRetry(undefined);
          setList(item.toppings || []);
          setOpen(true);
        }}
      >
        Topping · {item.toppings.filter((t) => t.available).length}/
        {item.toppings.length} đang bán
      </button>
      {open && (
        <ChefSheet title={item.name} onClose={() => setOpen(false)}>
          <section className="top-meal" aria-busy={!!pending}>
            <strong>
              {meal.name} · {displayServiceDate(date)}
            </strong>
            {list.map((t) => (
              <label key={t.id} className="top-option">
                <span>{t.name}</span>
                <small>{t.available ? "Đang bán" : "Hết"}</small>
                <input
                  type="checkbox"
                  role="switch"
                  checked={t.available}
                  disabled={!!pending}
                  onChange={() => toggle(t)}
                />
              </label>
            ))}
            {retry && (
              <p role="alert">
                {retry.message}{" "}
                <button className="text-button" onClick={() => toggle(retry.t)}>
                  Thử lại
                </button>
              </p>
            )}
          </section>
        </ChefSheet>
      )}
    </>
  );
}
