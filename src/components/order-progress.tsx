"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { ORDER_EVENT_LABELS, parseUTC } from "@/lib/domain";

type Event = { status: string; note: string; created_at: string };
const stages = [
  "PLACED",
  "PAID",
  "ACCEPTED",
  "PREPARING",
  "DELIVERING",
  "DELIVERED",
  "COMPLETED",
];
const stageFor = (status: string) =>
  status === "PAYMENT_REPORTED"
    ? "PLACED"
    : ["EARLY_ALLOWED", "COOK_REMINDER", "COOK_OVERDUE"].includes(status)
      ? "ACCEPTED"
      : status;

export function OrderProgress({
  status,
  events,
  confirmedAt,
  autoAccepted = false,
}: {
  confirmedAt?: string | null;
  autoAccepted?: boolean;
  status: string;
  events: Event[];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const label = (stage: string) =>
    autoAccepted && stage === "ACCEPTED"
      ? "Nhận tự động"
      : ORDER_EVENT_LABELS[stage] || stage;
  if (confirmedAt && !events.some((e) => e.status === "PAID"))
    events = [
      ...events,
      {
        status: "PAID",
        created_at: confirmedAt,
        note: "Bếp đã xác nhận đủ tiền.",
      },
    ];
  const extras = [
    ...new Set([...events.map((e) => stageFor(e.status)), status]),
  ].filter((s) => !stages.includes(s));
  const stopped = ["CANCELLED", "REJECTED", "EXPIRED"].includes(status);
  const lastRecorded = Math.max(
    0,
    ...events.map((e) => stages.indexOf(stageFor(e.status))),
  );
  const steps = [
    ...(stopped ? stages.slice(0, lastRecorded + 1) : stages),
    ...extras,
  ];
  const active = selected && steps.includes(selected) ? selected : null;
  const selectedEvents = active
    ? events.filter((e) => stageFor(e.status) === active)
    : [];
  const at = stages.indexOf(status);
  const track = useRef<HTMLDivElement>(null);
  const previous = useRef(at - 1);
  useLayoutEffect(() => {
    // Show the last hop on entry, then only the steps crossed by a status update.
    const from = previous.current;
    previous.current = at;
    if (
      !track.current ||
      from < 0 ||
      at <= from ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const duration = Math.min(540, 1200 / (at - from));
    for (let i = from + 1; i <= at; i++) {
      const step = track.current.children[i];
      const delay = (i - from - 1) * duration;
      if (i < at)
        step
          .querySelector(".progress-line")
          ?.animate?.(
            [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
            {
              duration,
              delay,
              easing: "ease-in-out",
              fill: "backwards",
            },
          );
      step
        .querySelector(".progress-step span")
        ?.animate?.(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.12)" },
            { transform: "scale(1)" },
          ],
          { duration: 240, delay: delay + duration, easing: "ease-out" },
        );
    }
  }, [at]);
  return (
    <section
      className="panel order-tracking"
      aria-label="Tiến trình và lịch sử đơn"
    >
      <div className="spread">
        <h2>Tiến trình đơn</h2>
        <span className="muted small">Chạm để xem chi tiết</span>
      </div>
      <div className="order-progress" ref={track}>
        {steps.map((s, i) => {
          const recorded = events.some((e) => stageFor(e.status) === s);
          const done = recorded || (at >= i && i < stages.length);
          return (
            <div key={s} className={done ? "done" : ""}>
              {i > 0 && done && (
                <i
                  className={`progress-line ${s === status && !["COMPLETED", "CANCELLED", "REJECTED", "EXPIRED"].includes(status) ? "is-current" : ""}`}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                aria-current={s === status ? "step" : undefined}
                className={`progress-step ${active === s ? "selected" : ""}`}
                aria-label={`Xem lịch sử ${label(s)}`}
                aria-expanded={active === s}
                aria-controls="order-stage-detail"
                onClick={() =>
                  setSelected((current) => (current === s ? null : s))
                }
              >
                <span>{done ? <Check size={14} /> : i + 1}</span>
                <small>{label(s)}</small>
                <ChevronDown size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div
        id="order-stage-detail"
        className={`order-stage-detail ${active ? "is-open" : ""}`}
        aria-hidden={!active}
        aria-live="polite"
      >
        {active && (
          <>
            <strong>{label(active)}</strong>
            {selectedEvents.length ? (
              selectedEvents.map((ev, i) => (
                <div key={`${ev.created_at}-${i}`}>
                  {ev.status !== active && <strong>{label(ev.status)}</strong>}
                  <time dateTime={parseUTC(ev.created_at).toISOString()}>
                    {parseUTC(ev.created_at).toLocaleString("vi-VN")}
                  </time>
                  {ev.note && <p>{ev.note}</p>}
                </div>
              ))
            ) : (
              <p>Chưa có thời gian ghi nhận cho bước này.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
