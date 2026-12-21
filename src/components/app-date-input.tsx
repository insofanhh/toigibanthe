"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
} from "lucide-react";
import { AppSelect } from "./app-select";
import {
  addCalendarDays,
  calendarDays,
  calendarToday,
  datePart,
  dateTimeWithinBounds,
  dateWithinBounds,
  displayDateValue,
  moveCalendarMonth,
  parseDateText,
} from "@/lib/date-input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  type?: "date" | "datetime-local";
};
const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
let handlingInvalidDate = false;

export function AppDateInput({
  type = "date",
  id,
  className = "",
  value,
  defaultValue,
  min,
  max,
  disabled,
  readOnly,
  onChange,
  onInvalid,
  ...props
}: Props) {
  const generatedId = useId();
  const controlId = id || `date-${generatedId}`;
  const native = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const days = useRef<HTMLDivElement>(null);
  const [internalValue, setInternalValue] = useState(
    String(defaultValue ?? ""),
  );
  const current = value === undefined ? internalValue : String(value);
  const [label, setLabel] = useState(props["aria-label"] || "Chọn ngày");
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [dateText, setDateText] = useState("");
  const [time, setTime] = useState("00:00");
  const [message, setMessage] = useState("");
  const [placement, setPlacement] = useState({
    top: 0,
    left: 0,
    width: 352,
    maxHeight: 640,
  });
  const withTime = type === "datetime-local";
  const minimum = min === undefined ? "" : String(min);
  const maximum = max === undefined ? "" : String(max);
  const minDay = datePart(minimum),
    maxDay = datePart(maximum);
  const today = calendarToday();
  const selectedDay = parseDateText(dateText);
  const candidate = selectedDay
    ? selectedDay + (withTime ? `T${time}` : "")
    : "";
  const withinBounds = Boolean(
    candidate && dateTimeWithinBounds(candidate, minimum, maximum),
  );
  const startYear = Math.max(
    Number(minDay.slice(0, 4)) || 1,
    Math.min(Number(month.slice(0, 4)) || 2026, Number(today.slice(0, 4))) -
      100,
    1,
  );
  const endYear = Math.min(
    Number(maxDay.slice(0, 4)) || 9999,
    Math.max(Number(month.slice(0, 4)) || 2026, Number(today.slice(0, 4))) + 20,
    9999,
  );

  useEffect(() => {
    const input = native.current,
      button = trigger.current;
    if (!input || !button) return;
    if (value === undefined && input.value !== internalValue)
      setInternalValue(input.value);
    const wrappingLabel = button.closest("label");
    const text = wrappingLabel?.querySelector(
      ":scope > span:not(.ui-date-input)",
    )?.textContent;
    const directText = wrappingLabel
      ? [...wrappingLabel.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent)
          .join(" ")
          .trim()
      : "";
    const next =
      props["aria-label"] ||
      text ||
      directText ||
      (!wrappingLabel && button.labels?.[0]?.textContent) ||
      props.title ||
      "Chọn ngày";
    if (next !== label) setLabel(next);
  });
  useEffect(() => {
    const form = native.current?.form;
    const reset = () =>
      queueMicrotask(() => {
        if (native.current) setInternalValue(native.current.value);
        setOpen(false);
      });
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);

  function show() {
    if (!native.current || native.current.matches(":disabled") || readOnly)
      return;
    let initial = datePart(native.current.value) || today;
    if (minDay && initial < minDay) initial = minDay;
    if (maxDay && initial > maxDay) initial = maxDay;
    setDay(initial);
    setDateText(displayDateValue(initial));
    setMonth(initial.slice(0, 7));
    setTime(
      native.current.value.includes("T")
        ? native.current.value.slice(11, 16)
        : new Date().toTimeString().slice(0, 5),
    );
    setMessage("");
    setOpen(true);
  }
  useEffect(() => {
    if (!open || !dialog.current || !trigger.current) return;
    const element = dialog.current,
      button = trigger.current;
    const scrollY = window.scrollY;
    const previous = {
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    const position = () => {
      const viewport = window.visualViewport;
      const height = viewport?.height || innerHeight;
      const offset = viewport?.offsetTop || 0;
      const r = button.getBoundingClientRect();
      const width = Math.min(368, innerWidth - 24);
      const maxHeight = Math.min(680, height - 24);
      const top =
        r.bottom + 6 + maxHeight <= height + offset
          ? r.bottom + 6
          : Math.max(
              offset + 12,
              Math.min(r.top, height + offset - maxHeight - 12),
            );
      setPlacement({
        top,
        left: Math.max(12, Math.min(r.left, innerWidth - width - 12)),
        width,
        maxHeight,
      });
    };
    position();
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    element.showModal();
    days.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)
      ?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      element.close();
      // A parent dialog may have already restored the page during navigation.
      if (
        document.body.style.position === "fixed" &&
        document.body.style.top === `-${scrollY}px`
      ) {
        Object.assign(document.body.style, previous);
        window.scrollTo({ top: scrollY, behavior: "instant" });
      }
      if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (open && (disabled || readOnly || native.current?.matches(":disabled")))
      setOpen(false);
  });

  function pick(date: string) {
    if (!dateWithinBounds(date, minimum, maximum)) return;
    setDay(date);
    setDateText(displayDateValue(date));
    setMonth(date.slice(0, 7));
    setMessage("");
    if (withTime) {
      let next = `${date}T${time}`;
      if (minDay === date && next < minimum) next = minimum;
      if (maxDay === date && next > maximum) next = maximum;
      setTime(next.slice(11, 16));
    }
  }
  function viewMonth(next: string) {
    setMonth(next);
    let focusDay = selectedDay.startsWith(next) ? selectedDay : next + "-01";
    if (minDay && focusDay < minDay) focusDay = minDay;
    if (maxDay && focusDay > maxDay) focusDay = maxDay;
    setDay(focusDay);
  }
  function commit(next: string) {
    const input = native.current;
    if (!input || input.matches(":disabled") || readOnly) return;
    if (input.value !== next) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, next);
      if (!input.validity.valid && next) {
        setMessage("Ngày hoặc giờ chưa hợp lệ. Vui lòng kiểm tra lại.");
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, current);
        return;
      }
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const focused = (event.target as HTMLElement).dataset.day;
    if (!focused) return;
    let next = focused;
    if (event.key === "ArrowLeft") next = addCalendarDays(focused, -1);
    else if (event.key === "ArrowRight") next = addCalendarDays(focused, 1);
    else if (event.key === "ArrowUp") next = addCalendarDays(focused, -7);
    else if (event.key === "ArrowDown") next = addCalendarDays(focused, 7);
    else if (event.key === "Home") next = focused.slice(0, 7) + "-01";
    else if (event.key === "End")
      next = addCalendarDays(
        moveCalendarMonth(focused.slice(0, 7), 1) + "-01",
        -1,
      );
    else return;
    event.preventDefault();
    if (dateWithinBounds(next, minimum, maximum)) {
      pick(next);
      requestAnimationFrame(() =>
        days.current
          ?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)
          ?.focus({ preventScroll: true }),
      );
    }
  }
  const dates = month ? calendarDays(month) : [];
  const canMove = (count: number) => {
    if (!month) return false;
    const next = moveCalendarMonth(month, count);
    return (
      (!minDay || next >= minDay.slice(0, 7)) &&
      (!maxDay || next <= maxDay.slice(0, 7)) &&
      Number(next.slice(0, 4)) >= 1 &&
      Number(next.slice(0, 4)) <= 9999
    );
  };

  return (
    <span
      className={`ui-date-input ${className}`}
      data-disabled={disabled || undefined}
    >
      <input
        {...props}
        ref={native}
        id={`${controlId}-native`}
        type={type}
        value={value}
        defaultValue={defaultValue}
        min={min}
        max={max}
        disabled={disabled}
        readOnly={readOnly}
        className="ui-date-native"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          setInternalValue(event.target.value);
          onChange?.(event);
        }}
        onInvalid={(event) => {
          event.preventDefault();
          onInvalid?.(event);
          if (!handlingInvalidDate) {
            handlingInvalidDate = true;
            setTimeout(() => {
              handlingInvalidDate = false;
            }, 0);
            show();
            trigger.current?.focus({ preventScroll: true });
          }
        }}
      />
      <button
        ref={trigger}
        id={controlId}
        type="button"
        className="ui-date-trigger"
        disabled={disabled}
        aria-label={label}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        aria-required={props.required}
        aria-invalid={props["aria-invalid"]}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${controlId}-dialog` : undefined}
        aria-readonly={readOnly}
        onClick={(event) => {
          event.preventDefault();
          show();
        }}
      >
        <span data-placeholder={!current || undefined}>
          {displayDateValue(current) ||
            (withTime ? "dd/mm/yyyy · hh:mm" : "dd/mm/yyyy")}
        </span>
        <CalendarDays size={17} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            id={`${controlId}-dialog`}
            className="ui-select-dialog ui-date-dialog"
            aria-labelledby={`${controlId}-title`}
            style={placement}
            onCancel={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
            onClick={(event) => {
              if (event.target !== event.currentTarget) return;
              const r = event.currentTarget.getBoundingClientRect();
              if (
                event.clientX < r.left ||
                event.clientX > r.right ||
                event.clientY < r.top ||
                event.clientY > r.bottom
              )
                setOpen(false);
            }}
          >
            <div className="ui-select-heading">
              <h2 id={`${controlId}-title`}>{label}</h2>
              <button
                type="button"
                className="ui-select-close"
                aria-label="Đóng lịch"
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="ui-date-content">
              <div className="ui-date-month-heading">
                <button
                  type="button"
                  className="ui-date-nav"
                  aria-label="Tháng trước"
                  disabled={!canMove(-1)}
                  onClick={() => viewMonth(moveCalendarMonth(month, -1))}
                >
                  <ChevronLeft size={18} />
                </button>
                <AppSelect
                  aria-label="Tháng"
                  value={month.slice(5)}
                  onChange={(e) =>
                    viewMonth(month.slice(0, 5) + e.target.value)
                  }
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option
                      key={i}
                      value={String(i + 1).padStart(2, "0")}
                      disabled={
                        (!minDay
                          ? false
                          : `${month.slice(0, 4)}-${String(i + 1).padStart(2, "0")}` <
                            minDay.slice(0, 7)) ||
                        (!maxDay
                          ? false
                          : `${month.slice(0, 4)}-${String(i + 1).padStart(2, "0")}` >
                            maxDay.slice(0, 7))
                      }
                    >
                      Tháng {i + 1}
                    </option>
                  ))}
                </AppSelect>
                <AppSelect
                  aria-label="Năm"
                  value={month.slice(0, 4)}
                  onChange={(e) => {
                    let next = e.target.value + month.slice(4);
                    if (minDay && next < minDay.slice(0, 7))
                      next = minDay.slice(0, 7);
                    if (maxDay && next > maxDay.slice(0, 7))
                      next = maxDay.slice(0, 7);
                    viewMonth(next);
                  }}
                >
                  {Array.from(
                    { length: Math.max(0, endYear - startYear + 1) },
                    (_, i) => (
                      <option
                        key={i}
                        value={String(startYear + i).padStart(4, "0")}
                      >
                        {startYear + i}
                      </option>
                    ),
                  )}
                </AppSelect>
                <button
                  type="button"
                  className="ui-date-nav"
                  aria-label="Tháng sau"
                  disabled={!canMove(1)}
                  onClick={() => viewMonth(moveCalendarMonth(month, 1))}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <div className="ui-date-weekdays" aria-hidden="true">
                {weekdays.map((name) => (
                  <span key={name}>{name}</span>
                ))}
              </div>
              <div
                ref={days}
                className="ui-date-grid"
                role="grid"
                aria-label={`Lịch tháng ${Number(month.slice(5))} năm ${month.slice(0, 4)}`}
                onKeyDown={navigate}
              >
                {Array.from({ length: 6 }, (_, week) => (
                  <div role="row" key={week}>
                    {dates.slice(week * 7, week * 7 + 7).map((date) => (
                      <button
                        type="button"
                        role="gridcell"
                        key={date}
                        data-day={date}
                        aria-label={`Chọn ngày ${displayDateValue(date)}`}
                        aria-selected={date === selectedDay}
                        aria-current={date === today ? "date" : undefined}
                        data-outside={date.slice(0, 7) !== month || undefined}
                        disabled={!dateWithinBounds(date, minimum, maximum)}
                        tabIndex={date === day ? 0 : -1}
                        onClick={() => pick(date)}
                      >
                        {Number(date.slice(8))}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <div className="ui-date-manual">
                <label htmlFor={`${controlId}-text`}>Ngày/tháng/năm</label>
                <input
                  id={`${controlId}-text`}
                  type="text"
                  inputMode="numeric"
                  placeholder="dd/mm/yyyy"
                  maxLength={10}
                  value={dateText}
                  onChange={(e) => {
                    const digits = e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 8);
                    const formatted = [
                      digits.slice(0, 2),
                      digits.slice(2, 4),
                      digits.slice(4),
                    ]
                      .filter(Boolean)
                      .join("/");
                    setDateText(formatted);
                    setMessage("");
                    const date = parseDateText(formatted);
                    if (date) {
                      setDay(date);
                      setMonth(date.slice(0, 7));
                    }
                  }}
                  aria-invalid={Boolean(dateText && !selectedDay)}
                />
              </div>
              {withTime && (
                <div className="ui-date-time">
                  <span>
                    <Clock size={15} />
                    Giờ · phút
                  </span>
                  <AppSelect
                    aria-label="Giờ"
                    value={time.slice(0, 2)}
                    onChange={(e) => setTime(e.target.value + time.slice(2))}
                  >
                    {Array.from({ length: 24 }, (_, i) => (
                      <option key={i} value={String(i).padStart(2, "0")}>
                        {String(i).padStart(2, "0")}
                      </option>
                    ))}
                  </AppSelect>
                  <span aria-hidden="true">:</span>
                  <AppSelect
                    aria-label="Phút"
                    value={time.slice(3, 5)}
                    onChange={(e) => setTime(time.slice(0, 3) + e.target.value)}
                  >
                    {Array.from({ length: 60 }, (_, i) => (
                      <option key={i} value={String(i).padStart(2, "0")}>
                        {String(i).padStart(2, "0")}
                      </option>
                    ))}
                  </AppSelect>
                </div>
              )}
              {(message || !withinBounds) && (
                <p className="ui-date-error" role="status">
                  {message ||
                    (!selectedDay
                      ? "Nhập ngày theo dạng dd/mm/yyyy."
                      : `Chọn ngày${withTime ? " và giờ" : ""}${minimum ? ` từ ${displayDateValue(minimum)}` : ""}${maximum ? ` đến ${displayDateValue(maximum)}` : ""}.`)}
                </p>
              )}
            </div>
            <div className="ui-date-footer">
              {!props.required && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => commit("")}
                >
                  Xóa ngày
                </button>
              )}
              <button
                type="button"
                className="text-button"
                disabled={!dateWithinBounds(today, minimum, maximum)}
                onClick={() => pick(today)}
              >
                Hôm nay
              </button>
              <button
                type="button"
                className="button"
                disabled={!withinBounds}
                onClick={() => commit(candidate)}
              >
                Áp dụng
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </span>
  );
}
