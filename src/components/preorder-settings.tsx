"use client";
import { useState } from "react";
import { CalendarDays, Plus, Save } from "lucide-react";
import { Button, Field, Notice, useLoad } from "./app";
import { post, useApp } from "./providers";
import {
  deliveryTime,
  displayServiceDate,
  type DeliverySlot,
} from "@/lib/preorder-domain";
import { money, MEAL_NAMES, type MealId } from "@/lib/domain";

export function ChefScheduleSettings({
  date,
  onSaved,
}: {
  date: string;
  onSaved: () => void;
}) {
  const { revision } = useApp();
  const { data, error, reload } = useLoad(`chef/schedules?date=${date}`, [
    revision,
  ]);
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <p role="status">Đang tải lịch giao…</p>;
  return (
    <section className="schedule-settings">
      <div className="dashboard-heading">
        <h2>
          <CalendarDays size={18} /> Lịch giao · {displayServiceDate(date)}
        </h2>
      </div>
      <p className="muted small">
        Thêm món trước, sau đó đăng từng bữa. Bữa đã đăng tự mở bán theo lịch;
        đóng bếp hôm nay không ảnh hưởng ngày mai.
      </p>
      {!data.settings.enabled && (
        <Notice>
          Hệ thống đang tắt đặt trước mới. Các đơn đã đặt vẫn cần thực hiện.
        </Notice>
      )}
      {data.settings.openings.map((meal: any) => {
        const schedule = data.schedules.find(
          (s: any) => s.meal_id === meal.mealId,
        );
        return (
          <ChefMealSchedule
            key={date + meal.mealId + JSON.stringify(schedule)}
            date={date}
            meal={meal}
            schedule={schedule}
            onSaved={() => {
              reload();
              onSaved();
            }}
          />
        );
      })}
      {data.summary.length > 0 && (
        <div className="panel">
          <h3>Số suất đã thanh toán cần chuẩn bị</h3>
          {data.summary.map((r: any, index: number) => (
            <p key={index}>
              {r.name} · {MEAL_NAMES[r.meal_id as MealId]}{" "}
              <strong>{r.quantity} suất</strong>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
type SlotDraft = {
  id?: string;
  start: string;
  end: string;
  capacity: number;
  enabled: boolean;
};
function ChefMealSchedule({
  date,
  meal,
  schedule,
  onSaved,
}: {
  date: string;
  meal: any;
  schedule: any;
  onSaved: () => void;
}) {
  const { toast, refresh } = useApp();
  const [state, setState] = useState(schedule?.state || "draft");
  const [preorderEnabled, setPreorderEnabled] = useState(
    schedule ? Boolean(schedule.preorder_enabled) : true,
  );
  const [slots, setSlots] = useState<SlotDraft[]>(
    schedule?.slots?.length
      ? schedule.slots.map((s: DeliverySlot) => ({
          id: s.id,
          start: deliveryTime(s.startsAt),
          end: deliveryTime(s.endsAt),
          capacity: s.capacity,
          enabled: s.enabled,
        }))
      : [],
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  function update(index: number, patch: Partial<SlotDraft>) {
    setSlots((old) =>
      old.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );
  }
  return (
    <details className="panel meal-schedule-editor">
      <summary>
        <span>{meal.name}</span>
        <span
          className="status"
          data-status={
            state === "published"
              ? "PAID"
              : state === "paused"
                ? "CANCELLED"
                : "PENDING"
          }
        >
          {state === "published"
            ? "Đã đăng"
            : state === "paused"
              ? "Tạm dừng"
              : "Bản nháp"}
        </span>
      </summary>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await post("chef/schedules", {
              date,
              mealId: meal.mealId,
              state,
              preorderEnabled,
              slots,
            });
            toast("Đã lưu lịch bữa.");
            onSaved();
            refresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="muted small">
          Mở bán {schedule ? deliveryTime(schedule.opens_at) : meal.time} · Hết
          nhận {schedule ? deliveryTime(schedule.cutoff_at) : meal.cutoff}
          {meal.cutoffOffset ? " ngày kế tiếp" : ""}. Giờ đã đăng được giữ cố
          định.
        </p>
        <label className="label-checkbox">
          <input
            type="checkbox"
            checked={preorderEnabled}
            onChange={(e) => setPreorderEnabled(e.target.checked)}
          />
          Nhận đặt trước khi lịch này thuộc ngày mai
        </label>
        <div className="slot-editor-list">
          {slots.map((s, index) => (
            <div className="slot-editor-row" key={s.id || index}>
              <Field label="Từ">
                <input
                  type="time"
                  required
                  value={s.start}
                  onChange={(e) => update(index, { start: e.target.value })}
                />
              </Field>
              <Field label="Đến">
                <input
                  type="time"
                  required
                  value={s.end}
                  onChange={(e) => update(index, { end: e.target.value })}
                />
              </Field>
              <Field label="Tối đa đơn">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={s.capacity}
                  onChange={(e) =>
                    update(index, { capacity: Number(e.target.value) })
                  }
                />
              </Field>
              <label className="label-checkbox">
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={(e) => update(index, { enabled: e.target.checked })}
                />
                Nhận
              </label>
            </div>
          ))}
        </div>
        <Button
          secondary
          disabled={busy || slots.length >= 24}
          onClick={() => {
            const start = slots.at(-1)?.end || meal.time;
            const [h, m] = start.split(":").map(Number);
            const endMinutes = (h * 60 + m + 30) % 1440;
            setSlots([
              ...slots,
              {
                start,
                end:
                  `${Math.floor(endMinutes / 60)}`.padStart(2, "0") +
                  ":" +
                  `${endMinutes % 60}`.padStart(2, "0"),
                capacity: 10,
                enabled: true,
              },
            ]);
          }}
        >
          <Plus size={15} />
          Thêm khung giao
        </Button>
        <Field label="Trạng thái">
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="draft">Bản nháp</option>
            <option value="published">
              Đăng thực đơn, tự mở bán theo lịch
            </option>
            <option value="paused">Tạm dừng nhận đơn mới</option>
          </select>
        </Field>
        {error && <Notice error>{error}</Notice>}
        <Button type="submit" disabled={busy}>
          <Save size={16} />
          {busy ? "Đang lưu…" : "Lưu lịch bữa"}
        </Button>
      </form>
    </details>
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
        Đặt trước cho ngày mai
      </h2>
      <label className="label-checkbox">
        <input type="checkbox" name="enabled" defaultChecked={data.enabled} />
        Cho phép nhận đặt trước cho ngày mai
      </label>
      <p className="muted small">
        Không chọn ngày khác. Giờ dưới đây áp dụng khi tạo lịch mới; lịch đã
        đăng và đơn cũ giữ nguyên.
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
            <select name={"offset-" + m.mealId} defaultValue={m.dayOffset}>
              <option value="0">Cùng ngày</option>
              <option value="1">Ngày kế tiếp</option>
            </select>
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
