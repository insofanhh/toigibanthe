"use client";
import { AppSelect } from "./app-select";
import { useState } from "react";
import { CalendarDays, Save, Play, Pause } from "lucide-react";
import { Button, Field, Notice, useLoad } from "./app";
import { post, useApp } from "./providers";
import { displayServiceDate, deliveryTime } from "@/lib/preorder-domain";
import { money, MEAL_NAMES, type MealId } from "@/lib/domain";

export function ChefMealPublication({
  date,
  meal,
  schedule,
  preorderAllowed,
  onSaved,
}: {
  date: string;
  meal: { id: string; name: string };
  schedule?: { state: string; preorder_enabled: boolean | number };
  preorderAllowed: boolean;
  onSaved: () => void;
}) {
  const { toast, refresh, serverDate } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tomorrow = date !== serverDate;
  const published = schedule?.state === "published";
  const receiving =
    published && (!tomorrow || Boolean(schedule.preorder_enabled));
  async function update() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await post("chef/schedules", {
        date,
        mealId: meal.id,
        state: receiving ? "paused" : "published",
        preorderEnabled: tomorrow
          ? true
          : schedule
            ? Boolean(schedule.preorder_enabled)
            : true,
      });
      toast(
        receiving
          ? "Đã tạm dừng nhận đơn mới cho " + meal.name.toLowerCase() + "."
          : "Đã đăng " + meal.name.toLowerCase() + ".",
      );
      onSaved();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="meal-publication">
      <div className="meal-publication-actions">
        {receiving && (
          <span className="status" data-status="PAID">
            Đã đăng
          </span>
        )}
        {schedule?.state === "paused" && (
          <span className="status" data-status="CANCELLED">
            Tạm dừng
          </span>
        )}
        <button
          type="button"
          className={receiving ? "button secondary" : "button"}
          disabled={busy || (!receiving && tomorrow && !preorderAllowed)}
          onClick={() => void update()}
          aria-label={
            (receiving ? "Tạm dừng " : "Đăng ") + meal.name.toLowerCase()
          }
        >
          {receiving ? <Pause size={14} /> : <Play size={14} />}
          {busy ? "Đang lưu…" : receiving ? "Tạm dừng" : "Đăng bữa"}
        </button>
      </div>
      {!preorderAllowed && (
        <p className="muted small">Hệ thống đang tắt nhận đặt trước mới.</p>
      )}
      {error && <Notice error>{error}</Notice>}
    </div>
  );
}

export function ChefPreparationSummary({
  date,
  summary,
}: {
  date: string;
  summary: {
    name: string;
    topping_names?: string;
    meal_id: MealId;
    quantity: number;
    starts_at: string;
    ends_at: string;
    waiting: number;
    ready: number;
    cooking: number;
  }[];
}) {
  if (!summary.length) return null;
  return (
    <section className="panel">
      <h3>Đơn đặt trước · {displayServiceDate(date)}</h3>
      {summary.map((r, index) => (
        <div className="prep-breakdown" key={index}>
          <strong>
            {deliveryTime(r.starts_at)}–{deliveryTime(r.ends_at)} · {r.name}
          </strong>
          {r.topping_names && (
            <small className="topping-note">
              + {r.topping_names} · mỗi phần
            </small>
          )}
          <small>
            {MEAL_NAMES[r.meal_id]} · Đã đặt {r.quantity} suất
          </small>
          <span>
            Chờ nhận {r.waiting} · Cần nấu {r.ready} · Đang nấu {r.cooking}
          </span>
        </div>
      ))}
    </section>
  );
}

export function AdminPreorderSettings() {
  const { revision, toast, refresh } = useApp();
  const { data, error, reload } = useLoad("admin/preorders", [revision]);
  const [busy, setBusy] = useState(false),
    [saveError, setSaveError] = useState("");
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return null;
  return (
    <form
      className="panel form"
      key={JSON.stringify(data)}
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setSaveError("");
        try {
          await post("admin/preorders", {
            enabled: f.get("enabled") === "on",
            cancelMinutes: Number(f.get("cancel")),
            reminderMinutes: Number(f.get("reminder")),
            openings: data.openings.map((m: any) => ({
              mealId: m.mealId,
              time: f.get("open-" + m.mealId),
              dayOffset: Number(f.get("offset-" + m.mealId)),
            })),
          });
          toast("Đã lưu cài đặt đặt trước.");
          reload();
          refresh();
        } catch (e) {
          setSaveError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>
        <CalendarDays size={18} />
        Đặt trước theo bữa
      </h2>
      <label className="label-checkbox">
        <input type="checkbox" name="enabled" defaultChecked={data.enabled} />
        Cho phép đặt trước bữa chưa mở hôm nay và các bữa ngày mai
      </label>
      <p className="muted small">
        Đến giờ mở bán, khách mua ngay theo số suất còn lại. Thay đổi giờ chỉ áp
        dụng cho lịch mới.
      </p>
      {data.openings.map((m: any) => (
        <div className="preorder-opening-row" key={m.mealId}>
          <strong>{m.name}</strong>
          <Field label="Giờ mở bán">
            <input
              type="time"
              name={"open-" + m.mealId}
              defaultValue={m.time}
              required
            />
          </Field>
          <Field label="Ngày mở">
            <AppSelect name={"offset-" + m.mealId} defaultValue={m.dayOffset}>
              <option value="0">Cùng ngày</option>
              <option value="1">Ngày kế tiếp</option>
            </AppSelect>
          </Field>
          <small>
            Hết nhận {m.cutoff}
            {m.cutoffOffset ? " (+1 ngày)" : ""}
          </small>
        </div>
      ))}
      <div className="form-row">
        <Field label="Hạn hủy trước giờ mở bán (phút)">
          <input
            type="number"
            name="cancel"
            defaultValue={data.cancelMinutes}
            min={0}
            max={1440}
            required
          />
        </Field>
        <Field label="Nhắc chef trước giờ mở bán (phút)">
          <input
            type="number"
            name="reminder"
            defaultValue={data.reminderMinutes}
            min={0}
            max={1440}
            required
          />
        </Field>
      </div>
      {saveError && <Notice error>{saveError}</Notice>}
      <Button type="submit" disabled={busy}>
        <Save size={16} />
        Lưu đặt trước
      </Button>
    </form>
  );
}

export function AdminPreorderMonitor() {
  const { revision } = useApp();
  const { data, error } = useLoad("admin/preorders/overview", [revision]);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return null;
  return (
    <section className="panel">
      <h2>Đặt trước và lịch giao</h2>
      <p className="muted small">
        Tiền đã thanh toán cho đơn chưa hoàn thành không phải doanh số hoàn
        thành.
      </p>
      <div className="stats-grid">
        <div className="stat">
          <span>Đơn sắp phục vụ</span>
          <strong>{data.totals.orders_count}</strong>
        </div>
        <div className="stat">
          <span>Số suất</span>
          <strong>{data.totals.quantity}</strong>
        </div>
        <div className="stat">
          <span>Giá trị đã thanh toán</span>
          <strong>{money(Number(data.totals.paid_value))}</strong>
        </div>
        <div className="stat">
          <span>Quá giờ giao dự kiến</span>
          <strong>{data.totals.overdue}</strong>
        </div>
      </div>
      {data.days.length > 0 && (
        <div className="table-scroll">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Ngày phục vụ</th>
                <th>Bếp</th>
                <th>Đơn</th>
                <th>Số suất</th>
                <th>Đã thanh toán</th>
                <th>Đã hủy</th>
              </tr>
            </thead>
            <tbody>
              {data.days.map((d: any) => (
                <tr key={d.service_date + d.chef_id}>
                  <td>{displayServiceDate(d.service_date)}</td>
                  <td>{d.chef_name}</td>
                  <td>{d.orders_count}</td>
                  <td>{d.quantity}</td>
                  <td>{money(Number(d.paid_value))}</td>
                  <td>{d.cancelled}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
